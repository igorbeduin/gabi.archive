import {
  DEFAULT_SPARKLES,
  decimalComma,
  isHexColor,
  parseHexColorInput,
  parseSparkles,
  SILVER_SPARKLE_COLORS,
  type SiteConfig,
  SPARKLES_LIMITS,
  type Sparkles,
  type SparklesIssue,
  type SparklesIssueField,
  sparklesError,
  sparklesIssue,
} from '@gabi/catalog';
import { copyHexButton, escapeHtml, removeButton, syncColorPair } from './board-ui';

/**
 * Seção "Brilhinhos" do `/admin/site` (#770): as cores e os tamanhos do rastro do cursor e das
 * explosões da Home, no campo opcional `sparkles` do `site.json`. Sem o campo, o site usa o rosa
 * misturado (a cor do About e, a cada 4 estrelas, a 4ª 2,5× maior). A tela só grava o campo depois
 * da primeira mudança; "Usar o padrão" o tira de novo.
 *
 * Os campos guardam no documento o que foi digitado, mesmo fora da regra (hex errado, número fora
 * do limite), para o save ser recusado com o aviso (`sparklesBlocker`, a mesma regra da Function,
 * `sparklesError`) em vez de gravar o valor anterior em silêncio. Só hex validado chega a `style`.
 * O aviso aparece ao lado do campo de onde vem (`sparklesIssue`, #850): num resumo só, embaixo de
 * tudo, um tamanho fora da regra parecia culpa da cor que acabou de ser adicionada.
 */

/** Explicação do cartão. */
export const SPARKLES_HINT =
  'O rastro do mouse e as explosões da Home. Sem mudança aqui, as estrelas usam a cor do About me, e uma a cada 4 sai maior.';

/** Os presets de cor (#770): o rosa do About (o padrão, sem lista) e o prata do protótipo. */
const PRESETS = {
  about: { label: 'Rosa do About', colors: undefined, gradient: false },
  silver: { label: 'Prata', colors: SILVER_SPARKLE_COLORS, gradient: true },
} as const;
type PresetKey = keyof typeof PRESETS;

/** Campos numéricos e interruptores da configuração. */
type NumberField = 'radius' | 'mixEvery' | 'mixScale';
/** Os campos com aviso próprio ao lado (#850): as cores e os números. */
const ERROR_FIELDS = ['colors', 'radius', 'mixEvery', 'mixScale'] as const;
type ToggleField = 'gradient' | 'mix';

/** A configuração na tela: a do documento (como foi digitada) ou o padrão. */
export function sparklesOf(config: SiteConfig): Sparkles {
  return config.sparkles ?? DEFAULT_SPARKLES;
}

/** A lista de cores do documento, criada com a cor do About na primeira mudança de cor. */
function editableColors(config: SiteConfig, fallback: string): string[] {
  const sparkles = editable(config);
  sparkles.colors ??= [fallback];
  return sparkles.colors;
}

/** A configuração do documento, criada a partir do padrão na primeira mudança. */
function editable(config: SiteConfig): Sparkles {
  config.sparkles ??= { ...DEFAULT_SPARKLES };
  return config.sparkles;
}

/**
 * Chave de comparação da seção para o "há alterações": as chaves numa ordem fixa (Prata → Rosa →
 * Prata não conta) e o padrão explícito igual à falta do campo (ligar e desligar a mistura também
 * não conta).
 */
export function sparklesChangeKey(config: SiteConfig): string {
  return JSON.stringify(config.sparkles ?? DEFAULT_SPARKLES, [
    'colors',
    ...Object.keys(DEFAULT_SPARKLES),
  ]);
}

/** O que impede o save na seção, ou `null`. */
export function sparklesBlocker(config: SiteConfig): string | null {
  return config.sparkles === undefined ? null : sparklesError(config.sparkles);
}

/** O preset em vigor, para o `aria-pressed`; `null` quando as cores são outras. */
function activePreset(sparkles: Sparkles): PresetKey | null {
  if (sparkles.colors === undefined) {
    return sparkles.gradient ? null : 'about';
  }
  const silver =
    sparkles.gradient && JSON.stringify(sparkles.colors) === JSON.stringify(SILVER_SPARKLE_COLORS);
  return silver ? 'silver' : null;
}

const decimal = decimalComma;

/**
 * Resumo dos tamanhos, embaixo dos campos; vazio com um tamanho fora da regra (o aviso fica ao lado
 * do campo, #850). Uma cor errada não o esconde: os tamanhos são conferidos sem as cores. Uma
 * configuração inválida, sem campo próprio, é avisada aqui.
 */
export function sparklesSummary(sparkles: Sparkles): string {
  const sizes = sparklesIssue({ ...sparkles, colors: undefined });
  if (sizes) {
    // Sem campo onde mostrar (os interruptores fora de booleano, que a tela nunca grava): aqui.
    return sizes.field === 'config' ? sizes.message : '';
  }
  const small = `Pequenas de ${decimal(sparkles.radius)} a ${decimal(sparkles.radius * 2)} px`;
  if (!sparkles.mix) {
    return `${small}, todas do mesmo jeito.`;
  }
  const big = (value: number) => decimal(Math.round(value * 100) / 100);
  return `${small}; a cada ${sparkles.mixEvery} estrelas, a ${sparkles.mixEvery}ª sai ${decimal(sparkles.mixScale)}× maior (${big(sparkles.radius * sparkles.mixScale)} a ${big(sparkles.radius * 2 * sparkles.mixScale)} px).`;
}

/** O `id` do aviso de um campo, para o `aria-describedby`. */
const errorId = (field: SparklesIssueField) => `sparkles-error-${field}`;

/** O aviso de `field` (vazio quando o problema é de outro campo ou não há problema). */
function errorText(issue: SparklesIssue | null, field: SparklesIssueField): string {
  return issue?.field === field ? issue.message : '';
}

/** O lugar do aviso de um campo, logo depois dele; vazio, não ocupa espaço. */
function errorSlot(field: SparklesIssueField, issue: SparklesIssue | null) {
  return `<p class="edit-form__hint sparkles__error" id="${errorId(field)}" data-sparkles-error="${field}" aria-live="polite">${escapeHtml(errorText(issue, field))}</p>`;
}

/** Uma cor da lista: seletor, hex, "Copiar" (a cor em vigor, #849) e "Tirar". Sem a lista, a linha da cor do About (padrão). */
function colorRow(color: string | undefined, index: number, fallback: string, count: number) {
  const shown = isHexColor(color) ? color : fallback;
  const label = `Cor ${index + 1} dos brilhinhos`;
  const remove =
    count > 1
      ? removeButton(
          `data-action="sparkles-remove-color" data-index="${index}"`,
          `Tirar a cor ${index + 1}`
        )
      : '';
  return `<div class="sparkles__color" data-sparkles-color-row="${index}"><span class="sparkles__swatch" style="background-color: ${shown}" aria-hidden="true"></span><label class="edit-form__label site-colors__picker"><span>${label}</span><input type="color" data-sparkles-color="${index}" value="${shown}" aria-describedby="${errorId('colors')}" /></label><label class="edit-form__label"><span>Hex da cor ${index + 1}</span><input type="text" data-sparkles-color="${index}" value="${escapeHtml(color ?? '')}" placeholder="${shown}" maxlength="7" spellcheck="false" autocomplete="off" aria-describedby="${errorId('colors')}"${color !== undefined && !isHexColor(color) ? ' aria-invalid="true"' : ''} /></label>${copyHexButton(shown, `da cor ${index + 1} dos brilhinhos`)}${remove}</div>`;
}

/** Um campo de número com os limites da regra (no rótulo e nos atributos) e o aviso dele ao lado. */
function numberInput(
  field: NumberField,
  label: string,
  value: number,
  [min, max, step]: readonly [number, number, number],
  issue: SparklesIssue | null,
  disabled = false
) {
  const invalid = issue?.field === field ? ' aria-invalid="true"' : '';
  return `<div class="sparkles__field"><label class="edit-form__label"><span>${label}, de ${decimal(min)} a ${decimal(max)}</span><input type="number" data-sparkles-field="${field}" value="${Number.isFinite(value) ? value : ''}" min="${min}" max="${max}" step="${step}" inputmode="decimal" aria-describedby="${errorId(field)}"${invalid}${disabled ? ' disabled' : ''} /></label>${errorSlot(field, issue)}</div>`;
}

function toggle(field: ToggleField, label: string, checked: boolean) {
  return `<label class="sparkles__toggle"><input type="checkbox" data-sparkles-field="${field}"${checked ? ' checked' : ''} /> <span>${label}</span></label>`;
}

/** Os controles da seção (redesenhados quando a lista ou um interruptor muda). */
export function sparklesControlsMarkup(config: SiteConfig, fallback: string): string {
  const sparkles = sparklesOf(config);
  const preset = activePreset(sparkles);
  const colors = sparkles.colors ?? [undefined];
  const L = SPARKLES_LIMITS;
  const presets = (Object.keys(PRESETS) as PresetKey[])
    .map(
      (key) =>
        `<button type="button" class="board__btn" data-action="sparkles-preset" data-preset="${key}" aria-pressed="${preset === key}">${PRESETS[key].label}</button>`
    )
    .join('');
  const issue = sparklesIssue(sparkles);
  return `<div class="sparkles__presets" role="group" aria-label="Cores prontas">${presets}</div><fieldset class="site-form__group"><legend>Cores</legend>${colors.map((color, i) => colorRow(color, i, fallback, colors.length)).join('')}${errorSlot('colors', issue)}<p class="edit-form__hint">Sem cor escolhida, usa a do About me. Com mais de uma cor, cada estrela sai com uma delas, sorteada.</p><button type="button" class="board__btn" data-action="sparkles-add-color"${colors.length >= L.colorsMax ? ' disabled' : ''}>Adicionar cor</button>${toggle('gradient', 'Gradiente: cada estrela leva todas as cores, com um brilho branco no meio (como o Prata)', sparkles.gradient)}</fieldset><fieldset class="site-form__group"><legend>Tamanho</legend>${numberInput('radius', 'Tamanho das pequenas (px)', sparkles.radius, [L.radiusMin, L.radiusMax, 0.5], issue)}${toggle('mix', 'Misturar tamanhos', sparkles.mix)}<div class="sparkles__mix">${numberInput('mixEvery', 'Uma grande a cada', sparkles.mixEvery, [L.mixEveryMin, L.mixEveryMax, 1], issue, !sparkles.mix)}${numberInput('mixScale', 'Quantas vezes maior', sparkles.mixScale, [L.mixScaleMin, L.mixScaleMax, 0.1], issue, !sparkles.mix)}</div></fieldset><p class="edit-form__hint sparkles__summary" data-sparkles-summary aria-live="polite">${escapeHtml(sparklesSummary(sparkles))}</p><button type="button" class="board__btn" data-action="sparkles-default"${config.sparkles === undefined ? ' disabled' : ''}>Usar o padrão</button>`;
}

/** A seção inteira: os controles e, ao lado, a prévia (montada por `mountSparklesPreview`). */
export function sparklesMarkup(config: SiteConfig, fallback: string): string {
  return `<div class="sparkles" data-sparkles><div class="sparkles__controls" data-sparkles-controls>${sparklesControlsMarkup(config, fallback)}</div><div class="sparkles__preview" data-sparkles-preview role="img" aria-label="Prévia dos brilhinhos"><canvas class="sparkles__canvas" data-sparkles-sample aria-hidden="true"></canvas><canvas class="sparkles__canvas" data-sparkles-trail aria-hidden="true"></canvas><span class="sparkles__cue" aria-hidden="true">passe o mouse aqui</span></div></div>`;
}

/** A configuração válida para a prévia, ou `null` (a prévia mantém a anterior). */
export function previewSparkles(config: SiteConfig): Sparkles | null {
  return parseSparkles(sparklesOf(config));
}

/**
 * Um campo da seção mudou: grava em `config`. `'live'`: os controles ficam (o foco não pula), só o
 * resumo e a prévia mudam; `'structure'`: redesenhe os controles (um interruptor mudou o que fica
 * ligado); `false`: não é campo da seção.
 */
export function applySparklesInput(
  config: SiteConfig,
  target: EventTarget | null,
  fallback: string
): 'live' | 'structure' | false {
  if (!(target instanceof HTMLInputElement)) {
    return false;
  }
  const colorIndex = target.dataset.sparklesColor;
  if (colorIndex !== undefined) {
    const colors = editableColors(config, fallback);
    const parsed = parseHexColorInput(target.value);
    colors[Number(colorIndex)] = parsed ?? target.value.trim();
    return 'live';
  }
  // Os campos da seção são só os do markup acima: um interruptor ou um número.
  const field = target.dataset.sparklesField;
  if (field === undefined) {
    return false;
  }
  if (target.type === 'checkbox') {
    editable(config)[field as ToggleField] = target.checked;
    return 'structure';
  }
  editable(config)[field as NumberField] = target.value === '' ? Number.NaN : Number(target.value);
  return 'live';
}

/** Os botões da seção. `true`: mudou e os controles precisam ser redesenhados. */
export function applySparklesAction(
  config: SiteConfig,
  button: HTMLElement,
  fallback: string
): boolean {
  switch (button.dataset.action) {
    case 'sparkles-default':
      delete config.sparkles;
      return true;
    case 'sparkles-preset': {
      const preset = button.dataset.preset;
      if (!(preset && Object.hasOwn(PRESETS, preset))) {
        return false;
      }
      const sparkles = editable(config);
      const { colors, gradient } = PRESETS[preset as PresetKey];
      if (colors) {
        sparkles.colors = [...colors];
      } else {
        delete sparkles.colors;
      }
      sparkles.gradient = gradient;
      return true;
    }
    case 'sparkles-add-color': {
      const colors = editableColors(config, fallback);
      if (colors.length < SPARKLES_LIMITS.colorsMax) {
        colors.push(colors.at(-1) ?? fallback);
      }
      return true;
    }
    case 'sparkles-remove-color': {
      const colors = config.sparkles?.colors;
      if (colors && colors.length > 1) {
        colors.splice(Number(button.dataset.index), 1);
      }
      return true;
    }
    default:
      return false;
  }
}

/**
 * Depois de um campo mudar sem redesenhar: a amostra e os campos da cor editada, os avisos ao lado
 * dos campos, o resumo e o "Usar o padrão". `source`, o campo editado, não é reescrito (o cursor
 * não pula).
 */
export function syncSparklesControls(
  root: Element,
  config: SiteConfig,
  fallback: string,
  source: HTMLInputElement
): void {
  const sparkles = sparklesOf(config);
  const index = source.dataset.sparklesColor;
  if (index !== undefined) {
    syncColorRow(root, index, sparkles.colors?.[Number(index)], fallback, source);
  }
  // Editar uma cor do Prata tira o Prata de pressionado (e o contrário).
  const preset = activePreset(sparkles);
  for (const button of root.querySelectorAll<HTMLElement>('[data-preset]')) {
    button.setAttribute('aria-pressed', String(button.dataset.preset === preset));
  }
  syncErrors(root, sparklesIssue(sparkles));
  const summary = root.querySelector('[data-sparkles-summary]');
  const text = sparklesSummary(sparkles);
  if (summary && summary.textContent !== text) {
    summary.textContent = text;
  }
  root
    .querySelector('[data-action="sparkles-default"]')
    ?.toggleAttribute('disabled', config.sparkles === undefined);
}

/**
 * Os avisos ao lado dos campos (#850): o do campo com problema ganha a mensagem, os outros ficam
 * vazios; os números marcam `aria-invalid` (o hex de cada cor já o marca em `syncColorRow`).
 */
function syncErrors(root: Element, issue: SparklesIssue | null): void {
  for (const field of ERROR_FIELDS) {
    const slot = root.querySelector(`[data-sparkles-error="${field}"]`);
    const text = errorText(issue, field);
    // Só reescreve quando muda: a região viva não repete o aviso a cada tecla.
    if (slot && slot.textContent !== text) {
      slot.textContent = text;
    }
    const input =
      field === 'colors' ? null : root.querySelector(`[data-sparkles-field="${field}"]`);
    // `aria-invalid` vazio vale `false`: o valor tem de ser "true".
    if (issue?.field === field) {
      input?.setAttribute('aria-invalid', 'true');
    } else {
      input?.removeAttribute('aria-invalid');
    }
  }
}

/** A amostra, o seletor e o hex de uma cor; `source`, o campo editado, não é reescrito. */
function syncColorRow(
  root: Element,
  index: string,
  color: string | undefined,
  fallback: string,
  source: HTMLInputElement | null
): void {
  const valid = isHexColor(color);
  const shown = valid ? color : fallback;
  const row = root.querySelector(`[data-sparkles-color-row="${index}"]`);
  row
    ?.querySelector<HTMLElement>('.sparkles__swatch')
    ?.style.setProperty('background-color', shown);
  syncColorPair(row, shown, color ?? '', color !== undefined && !valid, source);
}

/**
 * A cor do About mudou (#748): sem lista de cores, a linha do padrão mostra a cor nova (amostra,
 * seletor e o hex de exemplo). Não redesenha: o foco fica no campo da cor do menu.
 */
export function syncSparklesFallback(root: Element, config: SiteConfig, fallback: string): void {
  if (sparklesOf(config).colors === undefined) {
    syncColorRow(root, '0', undefined, fallback, null);
  }
}
