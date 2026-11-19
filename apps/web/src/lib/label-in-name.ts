/**
 * Nome acessível que começa pelo texto visível do controle (WCAG 2.5.3,
 * "label in name"; regra `label-content-name-mismatch` do axe e do Lighthouse,
 * #548). Quem fala o que vê ("música off") aciona o controle por voz, e o leitor
 * de tela ainda ouve a ação ("tocar música").
 *
 * `visibleText` é o texto do DOM, sem o `text-transform` do CSS; espaços
 * repetidos viram um. Só a primeira letra muda de caixa, pelas regras do
 * idioma da página (`locale`): a do texto visível sobe ("Música off") e a da
 * ação desce ("tocar música"). Sem ação, o nome é só o texto visível.
 */
export function labelWithVisibleText(visibleText: string, action: string, locale: string): string {
  const visible = visibleText.replace(/\s+/g, ' ').trim();
  const verb = action.trim();
  if (!visible) {
    return verb;
  }
  if (!verb) {
    return capitalizeFirst(visible, locale);
  }
  return `${capitalizeFirst(visible, locale)}, ${lowercaseFirst(verb, locale)}`;
}

function capitalizeFirst(text: string, locale: string): string {
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1);
}

function lowercaseFirst(text: string, locale: string): string {
  return text.charAt(0).toLocaleLowerCase(locale) + text.slice(1);
}
