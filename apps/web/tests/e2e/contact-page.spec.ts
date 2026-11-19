import type { Locator, Page } from '@playwright/test';
import { settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * #540 — o contato do site é só a `/contato`: o botão flutuante "contato.exe" (#266, #423) saiu de
 * todas as páginas, e o card "Let's talk!" mostra um link para cada contato preenchido no
 * `site.json`, só com o nome. O banco do fixture tem todos os campos preenchidos (placeholders):
 * os três Instagrams, um site e o e-mail. Que campo vazio não vira link está em
 * `tests/unit/contact.test.ts`.
 */

const ROUTES = [
  '/',
  '/about',
  '/contato',
  '/archive',
  '/branding',
  '/trabalhos',
  '/colagens',
  '/showcase/leticia-piercer',
];
const enPath = (route: string) => (route === '/' ? '/en' : `/en${route}`);

test.describe('Sem botão nem caixa de contato flutuante (#540)', () => {
  for (const route of ROUTES) {
    for (const path of [route, enPath(route)]) {
      test(`${path}: nada de contato no canto`, async ({ page }) => {
        await page.goto(path);
        await expect(page.locator('main')).toBeAttached();
        await expect(page.locator('[data-contact-box], [data-contact-toggle]')).toHaveCount(0);
        // Nenhum controle fixo visível no canto inferior direito (onde ficava o botão).
        const corner = await page.evaluate(() => {
          const { innerWidth: width, innerHeight: height } = window;
          const fixed = (el: Element | null): boolean => {
            for (let node = el; node; node = node.parentElement) {
              if (getComputedStyle(node).position === 'fixed') {
                return true;
              }
            }
            return false;
          };
          // O botão Debug da Home fica nesse canto, mas só aparece em `astro dev`, com
          // `PUBLIC_DEBUG` ou `/?debug=1`: não é contato e fica de fora.
          return [...document.querySelectorAll('a, button')]
            .filter((el) => el.id !== 'home-debug-toggle')
            .filter((el) => el.checkVisibility() && fixed(el))
            .filter((el) => {
              const box = el.getBoundingClientRect();
              return box.right > width - 240 && box.bottom > height - 160;
            })
            .map((el) => el.outerHTML.slice(0, 120));
        });
        expect(corner).toEqual([]);
      });
    }
  }
});

const LINKS = {
  pt: [
    ['instagram', 'Instagram', 'https://instagram.com/PLACEHOLDER_pessoal'],
    ['archiveInstagram', 'Instagram do archive', 'https://instagram.com/PLACEHOLDER_archive'],
    ['studioInstagram', 'Instagram do estúdio', 'https://instagram.com/PLACEHOLDER_estudio'],
    ['site', 'Site', 'https://example.com/PLACEHOLDER_site'],
    ['email', 'Email', 'mailto:gabi@example.com'],
  ],
  en: [
    ['instagram', 'Instagram', 'https://instagram.com/PLACEHOLDER_pessoal'],
    ['archiveInstagram', 'Archive Instagram', 'https://instagram.com/PLACEHOLDER_archive'],
    ['studioInstagram', 'Studio Instagram', 'https://instagram.com/PLACEHOLDER_estudio'],
    ['site', 'Site', 'https://example.com/PLACEHOLDER_site'],
    ['email', 'Email', 'mailto:gabi@example.com'],
  ],
} as const;
const NEW_TAB = { pt: ' (abre em nova aba)', en: ' (opens in a new tab)' } as const;

test.describe('/contato com todos os contatos preenchidos (#540)', () => {
  for (const [locale, path] of [
    ['pt', '/contato'],
    ['en', '/en/contato'],
  ] as const) {
    test(`${path}: um link por campo, na ordem, só com o nome`, async ({ page }) => {
      await page.goto(path);
      const links = page.locator('.contato-card__link');
      await expect(links).toHaveCount(LINKS[locale].length);
      for (const [i, [key, label, href]] of LINKS[locale].entries()) {
        const link = links.nth(i);
        await expect(link).toHaveAttribute('data-contact-link', key);
        await expect(link).toHaveAttribute('href', href);
        if (key === 'email') {
          await expect(link).toHaveText(label);
          await expect(link).not.toHaveAttribute('target');
        } else {
          // O aviso de nova aba (#279) é texto oculto dentro do link.
          await expect(link).toHaveText(`${label}${NEW_TAB[locale]}`);
          await expect(link).toHaveAttribute('target', '_blank');
          await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
        }
        // Estrela rosa antes do nome, sem o `@` nem o endereço.
        const star = await link.evaluate((el) => getComputedStyle(el, '::before').content);
        expect(star).toContain('★');
        await expect(link).not.toContainText('@');
      }
    });
  }
});

type Box = { x: number; y: number; width: number; height: number };

async function boxOf(locator: Locator): Promise<Box> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('elemento sem caixa');
  }
  return box;
}

function intersects(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Acrescenta cópias do último link até a lista ter `count` (a Gabi pode acrescentar sites). */
async function growLinks(page: Page, count: number): Promise<void> {
  await page.locator('.contato-card__links').evaluate((list, n) => {
    const items = list.querySelectorAll(':scope > li');
    const last = items[items.length - 1];
    for (let i = items.length; i < n; i++) {
      list.appendChild(last.cloneNode(true));
    }
  }, count);
}

const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1280, height: 657 },
  { width: 393, height: 727 },
];

test.describe('/contato cabe na tela travada com todos os links (#540)', () => {
  for (const path of ['/contato', '/en/contato']) {
    for (const viewport of VIEWPORTS) {
      for (const count of [5, 8]) {
        test(`${path} em ${viewport.width} × ${viewport.height} com ${count} links`, async ({
          page,
        }) => {
          await page.setViewportSize(viewport);
          await page.goto(path);
          await settlePage(page);
          await growLinks(page, count);
          const links = page.locator('.contato-card__link');
          await expect(links).toHaveCount(count);

          const title = await boxOf(page.locator('.contato-card__title'));
          for (let i = 0; i < count; i++) {
            const box = await boxOf(links.nth(i));
            expect(intersects(title, box), `título x link ${i + 1}`).toBe(false);
            expect(box.x, `link ${i + 1} à esquerda da tela`).toBeGreaterThanOrEqual(0);
            expect(box.y, `link ${i + 1} acima da tela`).toBeGreaterThanOrEqual(0);
            expect(box.x + box.width, `link ${i + 1} à direita`).toBeLessThanOrEqual(
              viewport.width
            );
            expect(box.y + box.height, `link ${i + 1} abaixo`).toBeLessThanOrEqual(viewport.height);
          }
          const metrics = await page.evaluate(() => {
            const card = document.querySelector('.contato-card') as HTMLElement;
            return {
              client: document.documentElement.clientHeight,
              scroll: document.documentElement.scrollHeight,
              cardScroll: card.scrollHeight,
              cardClient: card.clientHeight,
            };
          });
          expect(metrics.scroll).toBeLessThanOrEqual(metrics.client + 1);
          expect(metrics.cardScroll).toBeLessThanOrEqual(metrics.cardClient + 1);
        });
      }
    }
  }
});
