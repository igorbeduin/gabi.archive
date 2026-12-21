import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * Navegação do fim do case (#724, ADR 019): no fim de cada case, os nomes dos cases da mesma lista
 * (Branding ou Trabalhos), na ordem da lista, numerados como "01."; o atual com uma moldura fina e
 * sem fundo, sem ser link (`aria-current="page"`); os outros, links sem borda nem fundo.
 *
 * O esperado sai dos manifestos do fixture (`packages/catalog/db/*.manifest.json`), que é o banco
 * que o SSR dos E2E lê (#191): a ordem e os títulos são os da lista, não uma lista fixa no teste.
 *
 * Medidas do desktop (px do quadro de 1920 do Figma, ESTIMADAS do print do fim da S2 Studio,
 * `ShowcaseCaseNav.astro`): moldura a 65 do fim da última mídia, ~100 de altura e 65 até o fim da
 * página; nomes de margem a margem (55 à esquerda, 65 à direita); letra de 62.
 */

const DB = join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/catalog/db');

type Entry = { slug: string; title: string };

function listOf(category: 'branding' | 'trabalhos'): Entry[] {
  const manifest = JSON.parse(readFileSync(join(DB, `${category}.manifest.json`), 'utf8')) as {
    order: string[];
    items: Record<string, Entry>;
  };
  return manifest.order.map((id) => manifest.items[id]);
}

const number = (i: number) => `${String(i + 1).padStart(2, '0')}.`;

/** Confere os nomes, a ordem, os links e o atual da navegação do fim do case. */
async function expectCaseNav(
  page: Page,
  { list, current, name, prefix }: { list: Entry[]; current: string; name: string; prefix: string }
) {
  const nav = page.getByRole('navigation', { name, exact: true });
  await expect(nav).toHaveCount(1);
  const items = nav.getByRole('listitem');
  await expect(items).toHaveText(list.map((entry, i) => `${number(i)} ${entry.title}`));

  const links = nav.getByRole('link');
  const others = list.filter((entry) => entry.slug !== current);
  await expect(links).toHaveCount(others.length);
  for (const [i, entry] of list.entries()) {
    const item = items.nth(i);
    if (entry.slug === current) {
      await expect(item.locator('a')).toHaveCount(0);
      await expect(item.locator('[aria-current="page"]')).toHaveText(`${number(i)} ${entry.title}`);
    } else {
      // O número fica fora do nome (`aria-hidden`), como nas listas.
      await expect(item.getByRole('link', { name: entry.title, exact: true })).toHaveAttribute(
        'href',
        `${prefix}/showcase/${entry.slug}`
      );
    }
  }
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
}

/** Borda e fundo de cada nome: o atual com moldura na cor do texto, os outros sem nada. */
async function frames(page: Page) {
  return page.locator('.showcase-case-nav__name').evaluateAll((names) =>
    names.map((el) => {
      const style = getComputedStyle(el);
      return {
        current: el.getAttribute('aria-current') === 'page',
        borderStyle: style.borderTopStyle,
        borderWidth: Number.parseFloat(style.borderTopWidth),
        borderColor: style.borderTopColor,
        borderColors: [
          style.borderTopColor,
          style.borderRightColor,
          style.borderBottomColor,
          style.borderLeftColor,
        ],
        color: style.color,
        background: style.backgroundColor,
        backgroundImage: style.backgroundImage,
      };
    })
  );
}

const TRANSPARENT = 'rgba(0, 0, 0, 0)';

test.describe('Showcase: navegação do fim do case (#724)', () => {
  test('num case de Trabalhos, os Trabalhos na ordem da lista, em PT e em EN', async ({ page }) => {
    const list = listOf('trabalhos');
    expect(list.length).toBeGreaterThan(1);

    await page.goto('/showcase/a-leste');
    await expectCaseNav(page, {
      list,
      current: 'a-leste',
      name: 'Trabalhos selecionados',
      prefix: '',
    });

    await page.goto('/en/showcase/a-leste');
    await expectCaseNav(page, { list, current: 'a-leste', name: 'Selected works', prefix: '/en' });
  });

  test('num case de Branding, os de Branding na ordem da lista', async ({ page }) => {
    const list = listOf('branding');
    await page.goto('/showcase/leticia-piercer');
    await expectCaseNav(page, {
      list,
      current: 'leticia-piercer',
      name: 'Cases de Branding',
      prefix: '',
    });
    // Nada da outra lista.
    for (const entry of listOf('trabalhos')) {
      await expect(page.locator('.showcase-case-nav')).not.toContainText(entry.title);
    }
  });

  test('o atual tem moldura fina sem fundo; os outros, sem borda e sem fundo', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/showcase/leticia-piercer');

    const names = await frames(page);
    expect(names).toHaveLength(listOf('branding').length);
    for (const name of names) {
      expect(name.background).toBe(TRANSPARENT);
      expect(name.backgroundImage).toBe('none');
      if (name.current) {
        expect(name.borderStyle).toBe('solid');
        expect(name.borderWidth).toBeGreaterThanOrEqual(1);
        expect(name.borderWidth).toBeLessThanOrEqual(2);
        // Na cor do texto, nos quatro lados (não a caixinha rosa).
        expect(new Set(name.borderColors)).toEqual(new Set([name.color]));
        expect(name.color).toBe('rgb(26, 26, 26)');
      } else {
        expect(new Set(name.borderColors)).toEqual(new Set([TRANSPARENT]));
      }
    }

    // Hover num link: continua sem fundo e sem borda.
    const link = page.locator('.showcase-case-nav').getByRole('link').first();
    await link.scrollIntoViewIfNeeded();
    await link.hover();
    const hovered = await link.evaluate((el) => {
      const style = getComputedStyle(el);
      return { background: style.backgroundColor, border: style.borderTopColor };
    });
    expect(hovered).toEqual({ background: TRANSPARENT, border: TRANSPARENT });
  });

  test('a navegação é o último bloco da coluna, depois da última mídia', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/showcase/a-leste');
    await settlePage(page);

    const layout = page.locator('.showcase-layout');
    await layout.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const m = await layout.evaluate((el) => {
      const column = el.querySelector('.showcase-layout__items');
      const nav = el.querySelector('.showcase-case-nav');
      const items = [...el.querySelectorAll('.showcase-item')];
      const names = [...el.querySelectorAll('.showcase-case-nav__name')].map((n) =>
        n.getBoundingClientRect()
      );
      const current = el.querySelector('.showcase-case-nav__name--current');
      return {
        navIsLastChild: column?.lastElementChild === nav,
        followsLastItem: items.at(-1)?.nextElementSibling === nav,
        lastItemBottom: items.at(-1)?.getBoundingClientRect().bottom ?? 0,
        layoutBottom: el.getBoundingClientRect().bottom,
        frame: current?.getBoundingClientRect().toJSON() as DOMRect,
        firstLeft: names[0].left,
        lastRight: names.at(-1)?.right ?? 0,
        tops: names.map((r) => Math.round(r.top)),
        fontSize: Number.parseFloat(getComputedStyle(current as Element).fontSize),
      };
    });
    expect(m.navIsLastChild).toBe(true);
    expect(m.followsLastItem).toBe(true);
    // Figma (estimativa): moldura a 65 da última mídia, ~100 de altura, 65 até o fim da página.
    expect(m.frame.top - m.lastItemBottom).toBeCloseTo(65, -1);
    expect(m.frame.height).toBeCloseTo(100, -1);
    expect(m.layoutBottom - m.frame.bottom).toBeCloseTo(65, -1);
    // Lado a lado, de margem a margem (55 do quadro à esquerda, 65 à direita, como no Figma).
    expect(new Set(m.tops).size).toBe(1);
    expect(m.firstLeft).toBeCloseTo(55, 0);
    expect(m.lastRight).toBeCloseTo(1920 - 65, 0);
    expect(m.fontSize).toBeCloseTo(62, 0);
  });

  test('no celular (390 × 844), os nomes quebram linha sem passar da tela', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/showcase/fylhas-do-dragao');
    await settlePage(page);

    const layout = page.locator('.showcase-layout');
    await layout.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const nav = page.locator('.showcase-case-nav');
    await expect(nav).toBeInViewport();
    const m = await layout.evaluate((el) => ({
      scrollWidth: el.scrollWidth,
      clientWidth: el.clientWidth,
      docScrollWidth: document.documentElement.scrollWidth,
      names: [...el.querySelectorAll('.showcase-case-nav__name')].map((n) => {
        const r = n.getBoundingClientRect();
        return {
          left: r.left,
          right: r.right,
          height: r.height,
          scrollWidth: n.scrollWidth,
          clientWidth: n.clientWidth,
        };
      }),
    }));
    expect(m.scrollWidth).toBeLessThanOrEqual(m.clientWidth);
    expect(m.docScrollWidth).toBeLessThanOrEqual(390);
    expect(m.names).toHaveLength(listOf('trabalhos').length);
    for (const name of m.names) {
      expect(name.left).toBeGreaterThanOrEqual(0);
      expect(name.right).toBeLessThanOrEqual(390);
      expect(name.height).toBeGreaterThanOrEqual(44);
      expect(name.scrollWidth).toBeLessThanOrEqual(name.clientWidth);
    }
  });

  test('pelo teclado, os links vêm depois da região do case; o atual não recebe foco', async ({
    page,
    hasTouch,
  }) => {
    test.skip(hasTouch, 'teclado físico');
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto('/showcase/a-leste');

    const region = page.getByRole('region', { name: 'A Leste' });
    let focused = false;
    for (let i = 0; i < 15 && !focused; i++) {
      await page.keyboard.press('Tab');
      focused = await region.evaluate((el) => el === document.activeElement);
    }
    expect(focused).toBe(true);

    const nav = page.getByRole('navigation', { name: 'Trabalhos selecionados', exact: true });
    await page.keyboard.press('Tab');
    await expect(nav.getByRole('link', { name: 'Fylhas do Dragão', exact: true })).toBeFocused();
    await expect(nav.getByRole('link', { name: 'Fylhas do Dragão', exact: true })).toBeInViewport();
    await page.keyboard.press('Tab');
    // A Leste (o atual) não é link: o Tab pula para o seguinte.
    await expect(nav.getByRole('link', { name: 'Djs Gostosas', exact: true })).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/showcase\/djs-gostosas$/);
  });
});
