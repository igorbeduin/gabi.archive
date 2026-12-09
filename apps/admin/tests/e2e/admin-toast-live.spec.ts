import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { fulfillTinyImage, getOnly } from './fixtures/read-route';

/**
 * #579 — a região viva do toast nunca sai da árvore de acessibilidade. O toast que se vê é um
 * popover (#379), que abre e fecha a cada mensagem; a região que fala é outra, fixa desde o
 * carregamento: a do quadro e, com o modal aberto (o resto da página fica inerte), a do modal.
 */

const SAVE_ERROR = 'Falha de teste no R2.';

const site = JSON.parse(
  readFileSync(new URL('../../../../packages/catalog/db/site.json', import.meta.url), 'utf8')
);

const musicFixture = {
  version: 1,
  catalog: 'music',
  mode: 'loop',
  order: ['happy-lullaby', 'kawaii-8bit'],
  items: {
    'happy-lullaby': {
      id: 'happy-lullaby',
      key: 'music/happy-lullaby-abc.mp3',
      ext: 'mp3',
      title: 'Happy Lullaby',
      artist: 'cynicmusic',
      duration: 39.6,
    },
    'kawaii-8bit': {
      id: 'kawaii-8bit',
      key: 'music/kawaii-8bit-abc.mp3',
      ext: 'mp3',
      title: 'Kawaii 8bit',
      artist: 'haruta',
      duration: 67.3,
    },
  },
};

const json = (body: unknown) => ({
  status: 200,
  contentType: 'application/json',
  body: JSON.stringify(body),
});

/** Todo PUT falha (o save mostra o erro no toast); o resto segue para as rotas do quadro. */
async function failEveryPut(page: Page) {
  await page.route('**/api/**', async (route) => {
    if (route.request().method() !== 'PUT') {
      await route.fallback();
      return;
    }
    await route.fulfill({
      status: 500,
      contentType: 'application/json',
      body: JSON.stringify({ error: SAVE_ERROR }),
    });
  });
}

type AxNode = { ignored: boolean; role: string | undefined; live: string | undefined };

/** O nó de `selector` na árvore de acessibilidade do Chromium (CDP), ou `null` sem o elemento. */
async function axNode(page: Page, selector: string): Promise<AxNode | null> {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
    if (!nodeId) {
      return null;
    }
    const { nodes } = await cdp.send('Accessibility.getPartialAXTree', {
      nodeId,
      fetchRelatives: false,
    });
    const node = nodes[0];
    const live = node?.properties?.find((p) => p.name === 'live')?.value.value;
    return {
      ignored: node?.ignored ?? true,
      role: node?.role?.value as string | undefined,
      live: live as string | undefined,
    };
  } finally {
    await cdp.detach();
  }
}

/** A região está na árvore como `status` educada. */
async function expectLiveInTree(page: Page, selector: string) {
  await expect
    .poll(() => axNode(page, selector))
    .toEqual({ ignored: false, role: 'status', live: 'polite' });
}

/** Grava cada texto que as regiões vivas do toast assumem, na ordem. */
async function recordLiveTexts(page: Page) {
  await page.evaluate(() => {
    const log: string[] = [];
    (window as unknown as { __toastLive: string[] }).__toastLive = log;
    for (const region of document.querySelectorAll('[data-toast-live]')) {
      new MutationObserver(() => log.push(region.textContent ?? '')).observe(region, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
  });
}

/** A mensagem `text` foi escrita duas vezes, com a região esvaziada entre as duas. */
async function expectAnnouncedTwice(page: Page, text: string) {
  await expect
    .poll(async () => {
      const log = await page.evaluate(
        () => (window as unknown as { __toastLive: string[] }).__toastLive
      );
      const first = log.indexOf(text);
      const cleared = first < 0 ? -1 : log.indexOf('', first + 1);
      return cleared >= 0 && log.indexOf(text, cleared + 1) > cleared;
    })
    .toBe(true);
}

const BOARD_LIVE = '[data-toast-live="board"]';
const DIALOG_LIVE = 'dialog[open] [data-toast-live="dialog"]';

/** Quadros em tabela + modal (#379): Acervo, Colagens, Branding, Trabalhos e Música. */
const MODAL_BOARDS = [
  { name: 'Acervo', path: '/admin', edge: 'Esta é a primeira peça da lista.' },
  { name: 'Colagens', path: '/admin/colagens', edge: 'Esta é a primeira peça da lista.' },
  { name: 'Branding', path: '/admin/branding', edge: 'Este é o primeiro projeto da lista.' },
  { name: 'Trabalhos', path: '/admin/trabalhos', edge: 'Este é o primeiro projeto da lista.' },
  { name: 'Música', path: '/admin/music', edge: 'Esta é a primeira faixa da lista.' },
] as const;

test.describe('Toast do admin: região viva sempre na árvore (#579)', () => {
  for (const board of MODAL_BOARDS) {
    test(`${board.name}: a região viva está na árvore antes, durante e depois do toast`, async ({
      page,
    }) => {
      await mockCatalogApi(page);
      await page.route(/\.(avif|webp|jpg|png)(\?.*)?$/, fulfillTinyImage);
      await page.route(
        '**/api/catalogs/music',
        getOnly((route) => route.fulfill(json(musicFixture)))
      );
      await failEveryPut(page);

      await page.goto(board.path);
      const rows = page.locator('[data-list] tr[data-item]');
      await expect(rows.first()).toBeVisible();
      const toast = page.locator('[data-toast]');

      // Antes da primeira mensagem: a região do quadro já está na árvore, e o popover não fala.
      await expectLiveInTree(page, BOARD_LIVE);
      await expect(toast).toHaveAttribute('aria-hidden', 'true');
      await recordLiveTexts(page);

      // Com o modal aberto, a região do modal fala; a mensagem repetida é anunciada de novo.
      await rows.first().locator('[data-action="select"]').click();
      const dialog = page.locator('dialog[open]');
      await expect(dialog).toBeVisible();
      await expectLiveInTree(page, DIALOG_LIVE);
      // Por isso a região do modal: com `showModal()`, a do quadro fica inerte, fora da árvore.
      await expect.poll(async () => (await axNode(page, BOARD_LIVE))?.ignored).toBe(true);
      await dialog.locator('[data-action="prev"]').click();
      await expect(page.locator(DIALOG_LIVE)).toHaveText(board.edge);
      await dialog.locator('[data-action="prev"]').click();
      await expectAnnouncedTwice(page, board.edge);
      await expect(toast).toHaveText(board.edge);

      // Uma alteração, o modal fecha e o toast some: a região do quadro continua na árvore.
      await dialog.locator('[data-action="move-down"]').click();
      await dialog.getByRole('button', { name: 'Concluir' }).click();
      await expect(dialog).toHaveCount(0);
      await expect(toast).not.toHaveClass(/is-visible/, { timeout: 5000 });
      await expectLiveInTree(page, BOARD_LIVE);

      // O erro do save chega à região do quadro, e de novo no segundo save igual.
      const save = page.locator('[data-action="save"]');
      await save.click();
      await expect(toast).toHaveAttribute('data-state', 'error');
      const message = (await toast.textContent()) ?? '';
      expect(message).not.toBe('');
      await expect(page.locator(BOARD_LIVE)).toHaveText(message);
      await expect(save).toBeEnabled();
      await save.click();
      await expectAnnouncedTwice(page, message);
      await expectLiveInTree(page, BOARD_LIVE);
    });
  }

  test('Sobre e contato: o erro do save é anunciado pela região fixa, duas vezes', async ({
    page,
  }) => {
    await page.route(
      '**/api/config/site',
      getOnly((route) => route.fulfill(json(site)))
    );
    await failEveryPut(page);
    await page.goto('/admin/site');
    const toast = page.locator('[data-toast]');
    await expectLiveInTree(page, BOARD_LIVE);
    await expect(toast).toHaveAttribute('aria-hidden', 'true');
    await recordLiveTexts(page);

    await page.locator('[data-field="site.description-en"]').fill('Digital portfolio');
    const save = page.locator('[data-action="save"]');
    await save.click();
    await expect(toast).toHaveAttribute('data-state', 'error');
    await expect(page.locator(BOARD_LIVE)).toContainText(SAVE_ERROR);
    const message = (await page.locator(BOARD_LIVE).textContent()) ?? '';
    await expect(save).toBeEnabled();
    await save.click();
    await expectAnnouncedTwice(page, message);
    await expect(toast).not.toHaveClass(/is-visible/, { timeout: 8000 });
    await expectLiveInTree(page, BOARD_LIVE);
  });

  test('Limpeza: sem popover, a mesma região fixa anuncia a mensagem repetida', async ({
    page,
  }) => {
    await page.route(
      '**/api/media/orphans',
      getOnly((route) => route.fulfill(json({ orphans: [] })))
    );
    await page.goto('/admin/limpeza');
    await expectLiveInTree(page, BOARD_LIVE);
    await recordLiveTexts(page);
    const scan = page.locator('[data-action="scan"]');
    await scan.click();
    await expect(page.locator(BOARD_LIVE)).toHaveText('Nenhum órfão.');
    await expect(scan).toBeEnabled();
    await scan.click();
    await expectAnnouncedTwice(page, 'Nenhum órfão.');
  });
});
