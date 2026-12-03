import { growList } from './fixtures/directory';
import { settlePage } from './fixtures/settle';
import { expect, test } from './fixtures/test';

/**
 * A lista do Branding cresce para cima a partir da base, no canto inferior esquerdo da tela desde
 * a #719 (antes, no direito, #354). Antes da #540 a base subia para livrar o botão "contato"
 * (#361); sem o botão, ela fica perto da borda de baixo. A última linha continua na tela e nada a
 * cobre, com 3 cases (o fixture) e com 5 (duas linhas a mais, clonadas no DOM: a lista é só CSS),
 * em 1920 × 1080 e em telas menores, em que o quadro encolhe.
 */

const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1366, height: 768 },
  { width: 1280, height: 720 },
];

test.describe('Última linha do Branding na tela e livre no canto inferior (#540, #719)', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'o layout do Figma é o do desktop');
  });

  for (const viewport of VIEWPORTS) {
    for (const count of [3, 5]) {
      test(`/branding em ${viewport.width} × ${viewport.height} com ${count} cases`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.goto('/branding');
        // Mede com a Archivo Narrow carregada: com a fonte de reserva a caixa do texto muda.
        await settlePage(page);

        const rows = page.locator('.directory > .video-hover-trigger');
        await expect(rows).toHaveCount(3);
        await growList(page, count);
        await expect(rows).toHaveCount(count);
        // As linhas clonadas podem pedir mídia e fonte de novo: assenta antes de medir.
        await settlePage(page);

        // A linha (a faixa de 96 do quadro, #719) não passa da borda de baixo. Na altura do meio do
        // texto, da esquerda para a direita, o ponto é da própria linha: nenhum controle fixo por
        // cima.
        const last = await rows
          .nth(count - 1)
          .locator('.project-card__label')
          .evaluate((label) => {
            const box = label.getBoundingClientRect();
            const row = label.closest('.video-hover-trigger') as HTMLElement;
            const y = box.top + box.height / 2;
            const covered = [0.05, 0.5, 0.95]
              .map((f) => box.left + box.width * f)
              .map((x) => ({ x, hit: document.elementFromPoint(x, y) }))
              .filter(({ hit }) => !hit || !row.contains(hit))
              .map(({ x, hit }) => `${Math.round(x)}: ${hit?.outerHTML.slice(0, 100)}`);
            return { bottom: row.getBoundingClientRect().bottom, covered };
          });
        expect(last.bottom).toBeLessThanOrEqual(viewport.height + 0.5);
        expect(last.covered).toEqual([]);
      });
    }
  }
});
