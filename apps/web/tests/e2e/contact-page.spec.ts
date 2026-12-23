import { expect, test } from './fixtures/test';

/**
 * #540 — o contato do site é só a `/contato`: o botão flutuante "contato.exe" (#266, #423) saiu de
 * todas as páginas, e o card "Let’s talk!" mostra um link para cada contato preenchido no
 * `site.json`, só com o nome. O banco do fixture tem todos os campos preenchidos (placeholders):
 * os três Instagrams, um site e o e-mail. Que campo vazio não vira link está em
 * `tests/unit/contact.test.ts`.
 *
 * #627 — a composição girada da página 16 do portfólio, com 1 a 10 links, está em
 * `contato-variants.spec.ts` (projeto `contato-variants`, que troca o `site.json` do fixture).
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
          return (
            [...document.querySelectorAll('a, button')]
              .filter((el) => el.id !== 'home-debug-toggle')
              // No celular em retrato, a flor do menu e a coluna dela ficam embaixo (#903).
              .filter((el) => !el.closest('.global-nav'))
              .filter((el) => el.checkVisibility() && fixed(el))
              .filter((el) => {
                const box = el.getBoundingClientRect();
                return box.right > width - 240 && box.bottom > height - 160;
              })
              .map((el) => el.outerHTML.slice(0, 120))
          );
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
    ['email', 'Email', null],
  ],
  en: [
    ['instagram', 'Instagram', 'https://instagram.com/PLACEHOLDER_pessoal'],
    ['archiveInstagram', 'Archive Instagram', 'https://instagram.com/PLACEHOLDER_archive'],
    ['studioInstagram', 'Studio Instagram', 'https://instagram.com/PLACEHOLDER_estudio'],
    ['site', 'Site', 'https://example.com/PLACEHOLDER_site'],
    ['email', 'Email', null],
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
        if (href === null) {
          // O e-mail não é `mailto:` (#713): é o `<summary>` que abre a caixinha com o endereço
          // (`contato-email-box.spec.ts`).
          expect(await link.evaluate((el) => el.tagName)).toBe('SUMMARY');
          await expect(link).not.toHaveAttribute('href');
          await expect(link).toHaveText(label);
        } else {
          await expect(link).toHaveAttribute('href', href);
          // O aviso de nova aba (#279) é texto oculto dentro do link.
          await expect(link).toHaveText(`${label}${NEW_TAB[locale]}`);
          await expect(link).toHaveAttribute('target', '_blank');
          await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
        }
        // Estrela vetorial antes do nome, fora da árvore de acessibilidade (#627), sem o `@` nem
        // o endereço.
        await expect(link.locator('svg.contato-card__star')).toHaveAttribute('aria-hidden', 'true');
        await expect(link).not.toContainText('★');
        await expect(link).not.toContainText('@');
      }
    });
  }
});
