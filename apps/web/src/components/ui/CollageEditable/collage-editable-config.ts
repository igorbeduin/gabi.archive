/**
 * Config JSON do CollageEditable — descreve quais controles existem e os
 * defaults. Omita chaves que não se aplicam (ex.: nav sem rotation/scale).
 *
 * Dump fields alinhados: `scale`, `rotation`, `gap`, `size`, `textSize`,
 * `fontWeight`, `x`, `y` (+ `id`).
 */

import { HOME_NAV_GAP_REM } from '@lib/home-nav-gap';

export type CollageTitleSize = 'xl' | '2xl' | '3xl' | 'hero';
export type CollageTextSize = 'xs' | 'sm' | 'base' | 'lg' | 'xl';
export type CollageFontWeight = 'regular' | 'bold';

export const COLLAGE_TITLE_SIZES: readonly CollageTitleSize[] = ['xl', '2xl', '3xl', 'hero'];

export const COLLAGE_TEXT_SIZES: readonly CollageTextSize[] = ['xs', 'sm', 'base', 'lg', 'xl'];

export const COLLAGE_FONT_WEIGHTS: readonly CollageFontWeight[] = ['regular', 'bold'];

/** Number input: min / optional max / step + optional default. Omit `max` for no upper clamp. */
export type CollageNumberControl = {
  min: number;
  max?: number;
  step: number;
  default?: number;
};

/** Select / enum: options + optional default. */
export type CollageSelectControl = {
  options: readonly string[];
  default?: string;
};

/**
 * Descriptor of editor capabilities for one collage item.
 * Presence of a key enables that control + dump field.
 */
export type CollageEditorConfig = {
  /** Enable pointer drag (position → `x` / `y` in dump). Default true when omitted only if other keys exist — prefer explicit `drag: true`. */
  drag?: boolean;
  /** Home layout sections: pointer drag locked to the Y axis. */
  dragY?: boolean;
  scale?: CollageNumberControl;
  rotation?: CollageNumberControl;
  gap?: CollageNumberControl;
  /** Home section box width in px (collage stage only). */
  width?: CollageNumberControl;
  /** Home section box height in px. */
  height?: CollageNumberControl;
  /** Persist a contrast background color on Home layout sections. */
  background?: boolean;
  /** DynamicTitle / HaloTitle token (`size` in dump). */
  size?: CollageSelectControl;
  /** Body `$text-*` token (`textSize` in dump). */
  textSize?: CollageSelectControl;
  /** Archivo Narrow weight: regular | bold (`fontWeight` in dump). */
  fontWeight?: CollageSelectControl;
  /**
   * Body / display / pixel (`fontFamily` in dump).
   * Documents the TextComposition contract; Home hint is not a CollageEditable.
   */
  fontFamily?: CollageSelectControl;
};

/** Image / star / text-label items: drag + scale + rotation. */
export const COLLAGE_IMAGE_CONFIG: CollageEditorConfig = {
  drag: true,
  scale: { min: 0.2, step: 0.01, default: 1 },
  rotation: { min: -180, max: 180, step: 1, default: 0 },
};

/** Hint line: image transforms + body typography (contract; Home uses TextComposition). */
export const COLLAGE_HINT_CONFIG: CollageEditorConfig = {
  drag: true,
  scale: { min: 0.2, step: 0.01, default: 1 },
  rotation: { min: -180, max: 180, step: 1, default: 0 },
  textSize: { options: COLLAGE_TEXT_SIZES, default: 'xs' },
  fontWeight: { options: COLLAGE_FONT_WEIGHTS, default: 'regular' },
  fontFamily: { options: ['body', 'display', 'pixel'], default: 'body' },
};

/**
 * Nav menu: drag + gap + title size (no scale/rotation). Hoje não controla a Home: o menu da Home
 * não é item do editor (fica numa `HomeSection`, e o vão vem do `itemGap` do HomeNav); o preset só
 * aparece nos testes do editor. O gap padrão é o mesmo do HomeNav (`HOME_NAV_GAP_REM`, #709).
 */
export const COLLAGE_NAV_CONFIG: CollageEditorConfig = {
  drag: true,
  // Passo de 0,025 rem (0,4 px): contém o padrão de 4,375 rem e os valores de antes (múltiplos de
  // 0,05), que um passo de 0,125 deixaria de fora.
  gap: { min: 0, max: 5, step: 0.025, default: HOME_NAV_GAP_REM },
  size: { options: COLLAGE_TITLE_SIZES, default: 'xl' },
};

/** Home flex sections (hint / nav): Y-only drag + height + contrast background. */
export const COLLAGE_SECTION_CONFIG: CollageEditorConfig = {
  drag: false,
  dragY: true,
  height: { min: 24, step: 1, default: 56 },
  background: true,
};

/** Home collage section: Y-only + framed width/height + contrast background. */
export const COLLAGE_STAGE_SECTION_CONFIG: CollageEditorConfig = {
  drag: false,
  dragY: true,
  width: { min: 200, step: 1, default: 1920 },
  height: { min: 120, step: 1, default: 866 },
  background: true,
};

/** Shallow-merge number/select defaults onto a preset (call-site overrides). */
export function collageConfig(
  base: CollageEditorConfig,
  overrides: {
    scaleDefault?: number;
    rotationDefault?: number;
    gapDefault?: number;
    widthDefault?: number;
    heightDefault?: number;
    sizeDefault?: string;
    textSizeDefault?: string;
    fontWeightDefault?: string;
  } = {}
): CollageEditorConfig {
  const next: CollageEditorConfig = { ...base };
  if (overrides.scaleDefault !== undefined && base.scale) {
    next.scale = { ...base.scale, default: overrides.scaleDefault };
  }
  if (overrides.rotationDefault !== undefined && base.rotation) {
    next.rotation = { ...base.rotation, default: overrides.rotationDefault };
  }
  if (overrides.gapDefault !== undefined && base.gap) {
    next.gap = { ...base.gap, default: overrides.gapDefault };
  }
  if (overrides.widthDefault !== undefined && base.width) {
    next.width = { ...base.width, default: overrides.widthDefault };
  }
  if (overrides.heightDefault !== undefined && base.height) {
    next.height = { ...base.height, default: overrides.heightDefault };
  }
  if (overrides.sizeDefault !== undefined && base.size) {
    next.size = { ...base.size, default: overrides.sizeDefault };
  }
  if (overrides.textSizeDefault !== undefined && base.textSize) {
    next.textSize = { ...base.textSize, default: overrides.textSizeDefault };
  }
  if (overrides.fontWeightDefault !== undefined && base.fontWeight) {
    next.fontWeight = { ...base.fontWeight, default: overrides.fontWeightDefault };
  }
  return next;
}
