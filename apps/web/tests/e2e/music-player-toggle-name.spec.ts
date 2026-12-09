import { expectMusicState, type MusicMode, mockMusic } from './fixtures/corner';
import { expect, type Page, test } from './fixtures/test';

/**
 * Botão da música como botão alternável (#559): o nome é fixo, "Música" / "Music", e o estado
 * sai só do `aria-pressed`. Antes o nome dizia o estado e a ação ("Música on, pausar música"),
 * e o leitor anunciava o estado em dobro com o "pressionado" do `aria-pressed`.
 */

const toggle = (page: Page) => page.locator('[data-music-toggle]');

const CASES = [
  { path: '/about', name: 'Música' },
  { path: '/en/about', name: 'Music' },
] as const;

/** O nome inteiro, sem estado nem ação, e o estado só no `aria-pressed`. */
async function expectToggle(page: Page, name: string, pressed: boolean) {
  await expect(toggle(page)).toHaveAccessibleName(name);
  await expect(toggle(page)).toHaveAttribute('aria-pressed', String(pressed));
  await expect(toggle(page)).not.toHaveAttribute('aria-label');
  // A faixa no `title` é descrição, não nome (#74, #559).
  await expect(toggle(page)).toHaveAccessibleDescription('Lullaby');
}

async function open(page: Page, path: string, mode: Exclude<MusicMode, 'none'>) {
  await mockMusic(page, mode);
  await page.goto(path);
  await expectMusicState(page, mode);
}

test.describe('Música: nome fixo e estado no aria-pressed (#559)', () => {
  for (const { path, name } of CASES) {
    test(`${path}: pausado e tocando têm o mesmo nome, "${name}"`, async ({ page }) => {
      await open(page, path, 'paused');
      await expectToggle(page, name, false);

      // `play()` resolve sem tocar de verdade: o estado é o que importa.
      await page.evaluate(() => {
        HTMLMediaElement.prototype.play = () => Promise.resolve();
      });
      await toggle(page).click();
      await expectMusicState(page, 'playing');
      await expectToggle(page, name, true);

      await toggle(page).click();
      await expectMusicState(page, 'paused');
      await expectToggle(page, name, false);
    });

    test(`${path}: esperando o gesto, "${name}" não pressionado`, async ({ page }) => {
      await open(page, path, 'waiting');
      await expectToggle(page, name, false);
    });
  }
});
