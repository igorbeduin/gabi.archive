import { z } from 'zod';
import { hexContrast } from './contrast.ts';
import { HexColorSchema, isHexColor } from './schemas.ts';

/**
 * Cores do site editáveis no admin (#748), no campo opcional `colors` do `site.json`: a de cada
 * item do menu da Home (halo do rótulo; a do About também é o fundo do About e o "rosa do
 * conjunto": flor e halo do menu da flor, brilhinhos, caixinhas e botões rosa) e a das bandejas do
 * /colagens. Sem valor, vale a paleta da Gabi aprovada na #702 (`DEFAULT_SITE_COLORS`, os mesmos
 * hex dos tokens `$color-nav-*` de `packages/styles/_variables.scss`); a bandeja sem valor fica na
 * cor do About. O site lê no frontmatter da página e põe as cores em variáveis CSS no `<html>`
 * (`apps/web/src/lib/site-colors.ts`), sem deploy.
 */

/** Itens do menu da Home, na ordem do menu (as chaves de `HOME_NAV_ROUTES` do site). */
export const SITE_COLOR_KEYS = [
  'about',
  'archive',
  'colagens',
  'branding',
  'trabalhos',
  'contato',
] as const;

export type SiteColorKey = (typeof SITE_COLOR_KEYS)[number];

/** A paleta da #702, aprovada pelo dono em 04/12/2026: o padrão de cada item sem cor no documento. */
export const DEFAULT_SITE_COLORS: Readonly<Record<SiteColorKey, string>> = {
  about: '#ffc6f7', // rosa
  archive: '#d5d3e5', // lilás
  colagens: '#e8d1e6', // rosa lavado
  branding: '#ae90ba', // roxinho
  trabalhos: '#95b7b7', // verde escuro
  contato: '#bccacb', // verde clarinho
};

/** O rótulo de cada item no menu da Home (PT), para as mensagens do admin e da Function. */
export const SITE_COLOR_LABELS: Readonly<Record<SiteColorKey, string>> = {
  about: 'About me',
  archive: 'Archive',
  colagens: 'Colagens',
  branding: 'Branding',
  trabalhos: 'Trabalhos Selecionados',
  contato: 'Contato',
};

/** Letra dos rótulos sobre a cor do item (`$color-text-dark`). */
export const SITE_COLOR_INK = '#1a1a1a';

/** Contraste mínimo da letra sobre a cor de um item (WCAG AA, texto normal). */
export const SITE_COLOR_MIN_CONTRAST = 4.5;

/**
 * Campo `colors` do `site.json`. Tudo opcional: o documento de antes dele continua válido, e o site
 * e o admin anteriores, que não o conhecem, o descartam na leitura. Só hex de 6 algarismos (#720):
 * o valor vai para uma variável CSS. O contraste mínimo fica no admin e na Function de escrita, não
 * no schema: um documento fora dele derrubaria o site inteiro (#475).
 */
export const SiteColorsSchema = z.object({
  about: HexColorSchema.optional(),
  archive: HexColorSchema.optional(),
  colagens: HexColorSchema.optional(),
  branding: HexColorSchema.optional(),
  trabalhos: HexColorSchema.optional(),
  contato: HexColorSchema.optional(),
  /** Bandejas do /colagens; sem valor, a cor do About. Não leva letra: sem contraste mínimo. */
  colagensTray: HexColorSchema.optional(),
});

export type SiteColors = z.infer<typeof SiteColorsSchema>;

/** Contraste da letra dos rótulos (`SITE_COLOR_INK`) sobre `hex`, já validado. */
export function siteColorContrast(hex: string): number {
  return hexContrast(hex, SITE_COLOR_INK);
}

/** O primeiro item com cor abaixo do contraste mínimo, ou `null`. Hex inválido também conta. */
export function lowContrastSiteColor(colors: SiteColors | undefined): SiteColorKey | null {
  for (const key of SITE_COLOR_KEYS) {
    const color = colors?.[key];
    if (
      color !== undefined &&
      (!isHexColor(color) || siteColorContrast(color) < SITE_COLOR_MIN_CONTRAST)
    ) {
      return key;
    }
  }
  return null;
}
