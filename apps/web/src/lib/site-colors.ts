import { isHexColor, SITE_COLOR_KEYS, type SiteColors } from '@gabi/catalog';

/**
 * Cores do `site.json` (#748) → o `style` do `<html>`: uma variável CSS por cor definida no
 * documento (`--nav-<item>`, `--colagens-tray`). As que faltam ficam no padrão do `:root`
 * (`styles/global.scss`, a paleta da #702), e a bandeja sem cor segue a do About. O `Layout` põe o
 * resultado no `<html>`, que o `ClientRouter` troca a cada navegação, e todo ponto que usava a cor
 * (halo dos rótulos, fundo do About, flor e menu da flor, brilhinhos, bandejas) lê a variável.
 *
 * O schema já recusa o que não é hex de 6 algarismos; a regex vale de novo aqui porque o valor
 * entra num atributo `style` (ADR 016): nada além de `#` e 6 algarismos hexadecimais chega lá.
 */
export function siteColorStyle(colors: SiteColors | undefined): string | undefined {
  if (!colors) {
    return undefined;
  }
  const declarations: string[] = [];
  for (const key of SITE_COLOR_KEYS) {
    const color = colors[key];
    if (isHexColor(color)) {
      declarations.push(`--nav-${key}:${color.toLowerCase()}`);
    }
  }
  if (isHexColor(colors.colagensTray)) {
    declarations.push(`--colagens-tray:${colors.colagensTray.toLowerCase()}`);
  }
  return declarations.length > 0 ? declarations.join(';') : undefined;
}
