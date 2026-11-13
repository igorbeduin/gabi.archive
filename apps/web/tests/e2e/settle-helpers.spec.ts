import { armAttributePulse, settleScrollTweens } from './fixtures/settle';
import { expect, test } from './fixtures/test';

// Os helpers de espera dos E2E (#329), numa página mínima: sem servidor nem banco.
test.describe('helpers de espera dos E2E', () => {
  test('armAttributePulse pega um pulso true → false curto demais para o expect', async ({
    page,
  }) => {
    await page.setContent('<div id="alvo" data-flag="false"></div>');
    const pulse = await armAttributePulse(page, '#alvo', 'data-flag');

    // O `true` não sobrevive à tarefa: nenhuma leitura de fora o vê, só o MutationObserver.
    await page.evaluate(() => {
      const element = document.getElementById('alvo') as HTMLElement;
      element.dataset.flag = 'true';
      element.dataset.flag = 'false';
    });

    await pulse();
    await expect(page.locator('#alvo')).toHaveAttribute('data-flag', 'false');
  });

  test('armAttributePulse pega o pulso em tarefas separadas e ignora o false sem true antes', async ({
    page,
  }) => {
    await page.setContent('<div id="alvo" data-flag="false"></div>');
    const pulse = await armAttributePulse(page, '#alvo', 'data-flag');

    await page.evaluate(() => {
      const element = document.getElementById('alvo') as HTMLElement;
      element.dataset.flag = 'false';
    });
    await expect(pulse({ timeout: 500 })).rejects.toThrow(/Timeout/);

    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const element = document.getElementById('alvo') as HTMLElement;
          element.dataset.flag = 'true';
          setTimeout(() => {
            element.dataset.flag = 'false';
            resolve();
          }, 50);
        })
    );
    await pulse();
  });

  test('settleScrollTweens falha sem nenhum elemento animado, em vez de passar vazio', async ({
    page,
  }) => {
    await page.setContent('<main>sem tilt, rotação nem chaveiro</main>');
    await expect(settleScrollTweens(page)).rejects.toThrow(/nenhum elemento casa/);
  });
});
