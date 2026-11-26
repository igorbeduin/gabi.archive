// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  CLIENTS_LIMIT_MESSAGE,
  CONTACTS_LIMIT_MESSAGE,
  clientsLimitHint,
  contactsLimitHint,
  hintElement,
  hintMarkup,
  type LimitHint,
  siteLabelLimitHint,
} from '../../src/lib/site-board';

/**
 * #630 — os avisos de limite têm duas formas, o markup do desenho da tela e o elemento que o quadro
 * põe enquanto se digita. As duas saem da mesma descrição (`LimitHint`) e têm de ser o mesmo nó.
 */
describe('avisos de limite: markup e DOM iguais (#596, #630)', () => {
  const hints: LimitHint[] = [
    contactsLimitHint(CONTACTS_LIMIT_MESSAGE),
    siteLabelLimitHint(2),
    clientsLimitHint(),
    { id: 'x', attribute: 'data-x', value: '<b>"&', text: '<script>alert(1)</script>' },
  ];

  for (const hint of hints) {
    it(`${hint.attribute}: o markup vira o mesmo nó do elemento`, () => {
      const template = document.createElement('template');
      template.innerHTML = hintMarkup(hint);
      const parsed = template.content.firstElementChild;
      expect(template.content.childElementCount).toBe(1);
      expect(parsed?.isEqualNode(hintElement(hint))).toBe(true);
      expect(parsed?.textContent).toBe(hint.text);
    });
  }

  it('o aviso dos clientes é o da #596', () => {
    expect(clientsLimitHint().text).toBe(CLIENTS_LIMIT_MESSAGE);
  });
});
