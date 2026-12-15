import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Page, test } from '@playwright/test';
import { mockCatalogApi } from './fixtures/catalog-mock';
import { fulfillTinyImage, TINY_PNG } from './fixtures/read-route';
import { UPLOAD_DONE_TIMEOUT } from './fixtures/upload';

/**
 * #380 — Guias do Acervo: o botão "Guias" no pé do menu abre a lista de tarefas, o cartão ocupa
 * o lugar dos links, o passo atual é marcado pelo estado do quadro e o controle dele ganha o
 * anel rosa. Upload, save e reindex respondem com o mock (sem R2).
 */

const DB_DIR = join(dirname(fileURLToPath(import.meta.url)), '../../../../packages/catalog/db');
const FIXTURE = JSON.parse(readFileSync(join(DB_DIR, 'archive.manifest.json'), 'utf8')) as {
  order: string[];
  items: Record<string, { date: string; title: string | { pt: string; en?: string } }>;
};
const items = FIXTURE.order.map((id) => FIXTURE.items[id]);
const noDate = (item: (typeof items)[number]) => !item?.date.trim();
const noEn = (item: (typeof items)[number]) =>
  typeof item?.title === 'string' || !item?.title.en?.trim();
const NO_DATE = items.filter(noDate).length;
const NO_EN = items.filter(noEn).length;
/** O selo conta peças: uma peça sem data e sem inglês conta 1. */
const WITH_PENDING = items.filter((item) => noDate(item) || noEn(item)).length;

const guidesBtn = (page: Page) => page.locator('[data-guide-button]');
const card = (page: Page) => page.locator('[data-guide-card]');
const status = (page: Page) => card(page).locator('[data-guide-status]');
const dialog = (page: Page) => page.locator('[data-piece-dialog]');
/**
 * O cartão está na camada de cima (popover aberto). Leitura única: use em `expect.poll`, ou depois
 * de esperar um texto escrito no mesmo `render` do guia (ex.: a região viva do modal).
 */
const isRaised = (page: Page) => card(page).evaluate((el) => el.matches(':popover-open'));
const saveBtn = (page: Page) => page.locator('[data-action="save"]');
/** Regiões vivas do passo: a do menu (modal fechado) e a de dentro do modal. */
const navLive = (page: Page) => page.locator('[data-guide-live]');
const dialogLive = (page: Page) => page.locator('[data-guide-live-dialog]');
const PINK_RING = 'rgb(232, 82, 138) 0px 0px 0px 3px';

/** O controle tem o anel rosa do passo atual. */
async function expectTarget(page: Page, selector: string) {
  const target = page.locator(selector);
  // Todos os controles do passo (↑ e ↓ são um passo só) têm o anel, e nenhum outro.
  await expect(target.first()).toHaveClass(/is-guide-target/);
  const count = await target.count();
  for (let i = 0; i < count; i += 1) {
    await expect(target.nth(i)).toHaveClass(/is-guide-target/);
  }
  await expect(page.locator('.is-guide-target')).toHaveCount(count);
  expect(await target.first().evaluate((el) => getComputedStyle(el).boxShadow)).toContain(
    PINK_RING
  );
}

type Box = { x: number; y: number; width: number; height: number };
const crosses = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Com o modal aberto e um guia ativo, o passo está à vista sem cobrir a ficha: ou o cartão subiu
 * (camada de cima) e o retângulo dele não cruza o do `<dialog>`, ou ele não subiu e a faixa do
 * alto do modal aparece de verdade (caixa medida: o `.visually-hidden` tem 1×1). Devolve se subiu.
 */
async function expectStepBesideDialog(page: Page): Promise<boolean> {
  const raised = await isRaised(page);
  const dialogBox = await dialog(page).boundingBox();
  const strip = await dialogLive(page).boundingBox();
  expect(dialogBox).not.toBeNull();
  if (raised) {
    const cardBox = await card(page).boundingBox();
    expect(cardBox).not.toBeNull();
    expect(crosses(cardBox as Box, dialogBox as Box)).toBe(false);
    // Inteiro na tela e sem nada cortado: por cima do modal ele é inerte e não rola.
    const { y, height } = cardBox as Box;
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y + height).toBeLessThanOrEqual(page.viewportSize()?.height ?? 0);
    const clipped = await card(page).evaluate((el) => el.scrollHeight > el.clientHeight + 1);
    expect(clipped).toBe(false);
    // A faixa fica só para o leitor de tela: o passo não aparece duas vezes, e a área que rola
    // não reserva espaço para ela.
    expect(strip?.height ?? 0).toBeLessThanOrEqual(1);
    expect(await dialogScrollPadding(page)).toBe('');
  } else {
    expect(strip?.height ?? 0).toBeGreaterThan(10);
    expect(strip?.width ?? 0).toBeGreaterThan(100);
    // A ficha rolada até o fim: a faixa continua no alto do modal (grudada no topo da rolagem).
    await dialog(page)
      .locator('.admin-dialog__body')
      .evaluate((el) => el.scrollTo(0, el.scrollHeight));
    const after = await dialogLive(page).boundingBox();
    const box = dialogBox as Box;
    expect(after?.height ?? 0).toBeGreaterThan(10);
    expect(after?.y ?? -1).toBeGreaterThanOrEqual(box.y);
    expect(after?.y ?? Number.POSITIVE_INFINITY).toBeLessThan(box.y + 40);
    // O campo focado não fica embaixo dela: a área que rola reserva a altura da faixa.
    const padding = await dialog(page)
      .locator('.admin-dialog__body')
      .evaluate((el) => Number.parseFloat(getComputedStyle(el).scrollPaddingTop));
    expect(padding).toBeGreaterThanOrEqual(Math.floor(after?.height ?? 0));
    await expectStripOnTop(page);
  }
  return raised;
}

/** O `scroll-padding-top` que o JS põe na área que rola do modal (vazio sem a faixa). */
const dialogScrollPadding = (page: Page) =>
  dialog(page)
    .locator('.admin-dialog__body')
    .evaluate((el) => (el as HTMLElement).style.scrollPaddingTop);

/**
 * Com a ficha rolada, a faixa fica por cima do que passa embaixo dela, mesmo de um elemento com
 * contexto de empilhamento próprio (o botão desabilitado tem `opacity: 0.4`), e a fita do modal
 * fica por cima da faixa.
 */
async function expectStripOnTop(page: Page) {
  const result = await dialogLive(page).evaluate((strip) => {
    const rect = strip.getBoundingClientRect();
    const x = rect.left + 12;
    const y = rect.bottom - 10;
    // O que rola por baixo do texto da faixa ganha `opacity`, como um botão desabilitado.
    const under = document
      .elementsFromPoint(x, y)
      .find(
        (el) =>
          el !== strip &&
          !strip.contains(el) &&
          el.closest('.admin-dialog__body') !== null &&
          !el.classList.contains('admin-dialog__body')
      ) as HTMLElement | undefined;
    if (under) {
      under.style.opacity = '0.4';
    }
    const top = document.elementFromPoint(x, y);
    const stripOnTop = top !== null && (top === strip || strip.contains(top));
    if (under) {
      under.style.opacity = '';
    }
    // A fita (`::before`, com `pointer-events: none`) não aparece no `elementFromPoint`: a ordem
    // sai do `z-index` calculado dos dois, no mesmo contexto (o `<dialog>`).
    const dialogEl = strip.closest('dialog') as HTMLElement;
    const tapeZ = Number(getComputedStyle(dialogEl, '::before').zIndex);
    const stripZ = Number(getComputedStyle(strip).zIndex);
    const tape = dialogEl.getBoundingClientRect();
    const tapeHit = document.elementFromPoint(tape.left + tape.width / 2, tape.top + 6);
    return {
      under: Boolean(under),
      stripOnTop,
      tapeZ,
      stripZ,
      tapeHitIsStrip: tapeHit === strip || Boolean(tapeHit && strip.contains(tapeHit)),
    };
  });
  expect(result.under).toBe(true);
  expect(result.stripOnTop).toBe(true);
  expect(result.tapeZ).toBeGreaterThan(result.stripZ);
  // Confirma que o `elementFromPoint` não distingue a fita: no centro dela, o topo é a faixa.
  expect(result.tapeHitIsStrip).toBe(true);
}

/** Espera o redesenho do cartão (o `sync` dos Guias roda no próximo quadro): dois quadros. */
async function nextFrames(page: Page) {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      )
  );
}

async function openAcervo(page: Page) {
  await mockCatalogApi(page);
  const ok = { status: 200, contentType: 'application/json', body: '{"success":true}' };
  await page.route('**/api/media/upload', (route) => route.fulfill(ok));
  await page.route('**/api/db/reindex', (route) => route.fulfill(ok));
  await page.route(/\/archive\/[^/?#]+\.(avif|webp|jpg|png)(\?.*)?$/, fulfillTinyImage);
  const saved: unknown[] = [];
  // O save apaga do bucket o que saiu do documento (#60): o teste confere o que foi pedido.
  const prunes: string[][] = [];
  await page.route('**/api/media/prune', async (route) => {
    const keys = (route.request().postDataJSON() as { keys: string[] }).keys;
    prunes.push(keys);
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ deleted: keys, kept: [], failed: [] }),
    });
  });
  await page.route('**/api/catalogs/*', async (route) => {
    if (route.request().method() === 'PUT') {
      saved.push(route.request().postDataJSON());
      await route.fulfill(ok);
      return;
    }
    await route.fallback();
  });
  await page.goto('/admin');
  await expect(page.locator('[data-list] tr[data-item]').first()).toBeVisible();
  return { saved, prunes };
}

test.describe('Admin Guias do Acervo (#380)', () => {
  test('selo e lista de tarefas: as contagens batem com os filtros, e tudo abre pelo teclado', async ({
    page,
  }) => {
    await openAcervo(page);
    await expect(guidesBtn(page)).toHaveAccessibleName(`Guias ${WITH_PENDING} peças com pendência`);

    await guidesBtn(page).focus();
    await page.keyboard.press('Enter');
    await expect(guidesBtn(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(card(page)).toBeVisible();
    // O cartão ocupa o lugar dos links do menu.
    await expect(page.locator('[data-admin-nav] .admin-nav__links')).toBeHidden();
    await expect(card(page).getByRole('heading', { name: 'O que você quer fazer?' })).toBeFocused();
    await expect(card(page).locator('[data-guide-action="start"]')).toHaveCount(5);
    await expect(card(page).getByRole('button', { name: /^Pôr a data numa peça/ })).toContainText(
      `${NO_DATE} sem data`
    );
    await expect(
      card(page).getByRole('button', { name: /^Traduzir uma peça para o inglês/ })
    ).toContainText(`${NO_EN} sem inglês`);

    // Esc fecha, o menu volta e o foco volta ao botão.
    await page.keyboard.press('Escape');
    await expect(card(page)).toBeHidden();
    await expect(page.locator('[data-admin-nav] .admin-nav__links')).toBeVisible();
    await expect(guidesBtn(page)).toBeFocused();
    await expect(guidesBtn(page)).toHaveAttribute('aria-expanded', 'false');
  });

  test('Subir uma peça nova: Nova peça → arquivo → título → ano → salvar', async ({ page }) => {
    const { saved, prunes } = await openAcervo(page);
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Subir uma peça nova/ })
      .click();

    await expect(status(page)).toHaveText('Passo 1 de 5');
    await expect(navLive(page)).toHaveText('Passo 1 de 5: Clique em “Nova peça”');
    await expectTarget(page, '[data-action="new"]');

    await page.getByRole('button', { name: 'Nova peça' }).click();
    await expect(dialog(page)).toBeVisible();
    await expect(status(page)).toHaveText('Passo 2 de 5');
    // Com o modal aberto, o anúncio sai da região de dentro dele (o resto da página fica inerte).
    await expect(dialogLive(page)).toHaveText('Passo 2 de 5: Envie o arquivo na janela da peça');
    await expect(navLive(page)).toHaveText('');
    await expectTarget(page, '[data-dialog-body] label:has(> [data-field="file"])');
    // Com o modal aberto, o cartão fica na camada de cima, visível sobre o fundo escurecido.
    // A faixa acima já esperou o mesmo `render` que muda a camada; o retry é só defensivo (#824).
    await expect.poll(() => isRaised(page)).toBe(true);
    await expect(card(page)).toBeVisible();

    // Próxima no meio do guia: o anel não vai para o arquivo da outra peça, só para o Concluir.
    await dialog(page).getByRole('button', { name: 'Próxima' }).click();
    await expect(dialog(page).locator('[data-field="title"]')).not.toHaveValue('Nova peça');
    await expectTarget(page, '[data-dialog-body] .admin-dialog__done');
    await expect(dialogLive(page)).toContainText('Você abriu outra peça');
    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await card(page).getByRole('button', { name: 'Voltar para a peça nova' }).click();
    await expect(dialog(page).locator('[data-field="title"]')).toHaveValue('Nova peça');
    await expectTarget(page, '[data-dialog-body] label:has(> [data-field="file"])');

    await dialog(page)
      .locator('[data-field="file"]')
      .setInputFiles({ name: 'peca.png', mimeType: 'image/png', buffer: TINY_PNG });
    await expect(page.locator('[data-toast]')).toContainText('Arquivo enviado', {
      timeout: UPLOAD_DONE_TIMEOUT,
    });
    await expect(status(page)).toHaveText('Passo 3 de 5');
    await expectTarget(page, '[data-dialog-body] [data-field="title"]');
    await expect(card(page).locator('.is-current .guide__hint')).toContainText(
      'Depois confira a Data'
    );

    // Com foco no campo, o anel do guia não apaga o contorno de foco: os dois no mesmo elemento.
    const title = dialog(page).locator('[data-field="title"]');
    await title.focus();
    await expect(title).toBeFocused();
    const ring = await title.evaluate((el) => {
      const style = getComputedStyle(el);
      return { outline: style.outlineStyle, width: style.outlineWidth, shadow: style.boxShadow };
    });
    expect(ring.outline).toBe('solid');
    expect(ring.width).toBe('2px');
    expect(ring.shadow).toContain(PINK_RING);
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('Zine do guia');
    expect(await title.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('solid');

    // A peça nova já vem com o ano de hoje: o passo do ano já conta, e a dica de conferir a Data
    // continua no cartão, agora no passo de salvar.
    await expect(status(page)).toHaveText('Passo 5 de 5');
    await expect(card(page).locator('.is-current .guide__hint')).toHaveText(
      'Depois confira a Data: a peça nova já vem com o ano de hoje. Troque se ela for de outro ano.'
    );
    await expectTarget(page, '[data-dialog-body] .admin-dialog__done');

    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await expect(dialog(page)).toBeHidden();
    // O `<dialog>` fecha na hora; o cartão desce da camada de cima só no quadro seguinte (#824).
    await expect.poll(() => isRaised(page)).toBe(false);
    await expectTarget(page, '[data-action="save"]');

    await saveBtn(page).click();
    await expect(status(page)).toHaveText('Pronto.');
    await expect(card(page).locator('.guide__done')).toHaveText(
      'Pronto. A peça nova está salva com arquivo, título e ano.'
    );
    await expect(page.locator('.is-guide-target')).toHaveCount(0);
    expect(saved).toHaveLength(1);
    // Só entrou uma peça: o prune só pode pedir o `.avif` que o navegador não gerou para ela
    // (o janitor conta os derivados possíveis do upload), nunca arquivo de outra peça.
    const newId = (saved[0] as { order: string[] }).order[0];
    // Lista vazia (nenhum prune) também passa: o que se exige é não pedir arquivo de outra peça.
    for (const key of prunes.flat()) {
      expect(key.startsWith(`archive/${newId}-`) && key.endsWith('.avif')).toBe(true);
    }

    await card(page).getByRole('button', { name: 'Fechar' }).click();
    await expect(card(page)).toBeHidden();
    await expect(guidesBtn(page)).toBeFocused();
  });

  test('Pôr a data numa peça: liga "Sem data", "Abrir uma", ano, salvar', async ({ page }) => {
    await openAcervo(page);
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Pôr a data numa peça/ })
      .click();

    await expect(page.getByRole('button', { name: /^Sem data/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(status(page)).toHaveText('Passo 1 de 3');
    await expectTarget(page, '[data-list]');

    await card(page).getByRole('button', { name: 'Abrir uma' }).click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).locator('[data-field="date"]')).toHaveValue('');
    await expect(status(page)).toHaveText('Passo 2 de 3');
    await expectTarget(page, '[data-dialog-body] [data-field="date"]');

    // Fechar a janela no meio: o cartão oferece reabrir a mesma peça.
    await page.keyboard.press('Escape');
    await card(page).getByRole('button', { name: 'Abrir a peça de novo' }).click();
    await expect(dialog(page)).toBeVisible();

    await dialog(page).locator('[data-field="date"]').fill('2021');
    await expect(status(page)).toHaveText('Passo 3 de 3');
    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await saveBtn(page).click();
    await expect(card(page).locator('.guide__done')).toHaveText(
      'Pronto. A peça está salva com o ano.'
    );
  });

  test('reindex falhando: o cartão espera no passo de salvar, mesmo com a tela mudando durante o save', async ({
    page,
  }) => {
    await openAcervo(page);
    // O primeiro reindex demora e falha (500); o segundo dá certo. Registrada depois, esta rota
    // vence a do `openAcervo`.
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    await page.route('**/api/db/reindex', async (route) => {
      calls += 1;
      if (calls === 1) {
        await gate;
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: '{"error":"x"}',
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '{"success":true}',
      });
    });
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Pôr a data numa peça/ })
      .click();
    await card(page).getByRole('button', { name: 'Abrir uma' }).click();
    await dialog(page).locator('[data-field="date"]').fill('2021');
    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await saveBtn(page).click();
    await expect.poll(() => calls).toBe(1);

    // Documento gravado, reindex ainda no ar: um redesenho (o filtro) não pode dar o guia por pronto.
    await page.getByRole('button', { name: /^Todas/ }).click();
    await expect(page.getByRole('button', { name: /^Todas/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await nextFrames(page);
    await expect(status(page)).toHaveText('Passo 3 de 3');
    release();
    await expect(page.locator('[data-toast]')).toHaveAttribute('data-state', 'error');
    await nextFrames(page);
    await expect(status(page)).toHaveText('Passo 3 de 3');
    await expect(card(page).locator('.guide__done')).toHaveCount(0);

    await saveBtn(page).click();
    await expect(card(page).locator('.guide__done')).toHaveText(
      'Pronto. A peça está salva com o ano.'
    );
    expect(calls).toBe(2);
  });

  test('Traduzir uma peça para o inglês: liga "Sem inglês", "Abrir uma", Título (EN), salvar', async ({
    page,
  }) => {
    const { saved } = await openAcervo(page);
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Traduzir uma peça para o inglês/ })
      .click();

    await expect(page.getByRole('button', { name: /^Sem inglês/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    await expect(status(page)).toHaveText('Passo 1 de 3');
    await card(page).getByRole('button', { name: 'Abrir uma' }).click();
    await expect(dialog(page)).toBeVisible();
    await expect(status(page)).toHaveText('Passo 2 de 3');
    await expectTarget(page, '[data-dialog-body] [data-field="title-en"]');

    await dialog(page).locator('[data-field="title-en"]').fill('Guide zine');
    await expect(status(page)).toHaveText('Passo 3 de 3');
    await expectTarget(page, '[data-dialog-body] .admin-dialog__done');
    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await saveBtn(page).click();
    await expect(card(page).locator('.guide__done')).toHaveText(
      'Pronto. A peça está salva com o título em inglês.'
    );
    expect(JSON.stringify(saved[0])).toContain('"en":"Guide zine"');
  });

  test('Mudar a ordem no site: escolher a peça, ↑ ↓ e salvar', async ({ page }) => {
    const { saved } = await openAcervo(page);
    const rows = page.locator('[data-list] tr[data-item]');
    const second = await rows.nth(1).getAttribute('data-item');
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Mudar a ordem no site/ })
      .click();
    await expect(status(page)).toHaveText('Passo 1 de 3');
    await expectTarget(page, '[data-list]');

    await rows.nth(1).click();
    await expect(dialog(page)).toBeVisible();
    await expect(status(page)).toHaveText('Passo 2 de 3');
    // ↑ e ↓ são o mesmo passo: os dois recebem o anel.
    await expectTarget(
      page,
      '[data-dialog-body] [data-action="move-up"], [data-dialog-body] [data-action="move-down"]'
    );

    await dialog(page).getByRole('button', { name: 'Mover para cima' }).click();
    await expect(status(page)).toHaveText('Passo 3 de 3');
    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await saveBtn(page).click();
    await expect(card(page).locator('.guide__done')).toHaveText('Pronto. A nova ordem está salva.');
    expect((saved[0] as { order: string[] }).order[0]).toBe(second);
  });

  test('Tirar uma peça do site: escolher a peça, Apagar peça e salvar', async ({ page }) => {
    const { saved, prunes } = await openAcervo(page);
    const first = page.locator('[data-list] tr[data-item]').first();
    const id = await first.getAttribute('data-item');
    page.on('dialog', (confirm) => void confirm.accept());
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Tirar uma peça do site/ })
      .click();
    await expect(status(page)).toHaveText('Passo 1 de 3');

    await first.click();
    await expect(status(page)).toHaveText('Passo 2 de 3');
    await expectTarget(page, '[data-dialog-body] [data-action="delete"]');

    await dialog(page).getByRole('button', { name: 'Apagar peça' }).click();
    await expect(dialog(page)).toBeHidden();
    await expect(status(page)).toHaveText('Passo 3 de 3');
    await expect(card(page)).toContainText('Até você salvar, a peça continua no site.');
    await expectTarget(page, '[data-action="save"]');

    await saveBtn(page).click();
    await expect(card(page).locator('.guide__done')).toHaveText('Pronto. A peça saiu do site.');
    expect((saved[0] as { order: string[] }).order).not.toContain(id);
    // O prune pede só os arquivos da peça tirada, nada de outra peça.
    await expect.poll(() => prunes.length).toBe(1);
    expect(prunes[0]?.length).toBeGreaterThan(0);
    // O `toBeGreaterThan(0)` acima garante que este laço não roda em lista vazia.
    for (const key of prunes[0] ?? []) {
      expect(key.startsWith(`archive/${id}`)).toBe(true);
    }
  });

  test('Encerrar no meio de um guia tira o destaque e devolve o foco ao botão', async ({
    page,
  }) => {
    await openAcervo(page);
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Mudar a ordem no site/ })
      .click();
    await expect(page.locator('.is-guide-target')).toHaveCount(1);
    await card(page).getByRole('button', { name: 'Encerrar' }).click();
    await expect(card(page)).toBeHidden();
    await expect(page.locator('.is-guide-target')).toHaveCount(0);
    await expect(guidesBtn(page)).toBeFocused();
  });
  for (const { width, height, raises } of [
    { width: 375, height: 667, raises: false },
    { width: 390, height: 844, raises: false },
    { width: 844, height: 390, raises: false },
    { width: 900, height: 700, raises: false },
    { width: 926, height: 428, raises: false },
    { width: 1280, height: 800, raises: true },
  ]) {
    test(`${width}×${height}: o passo fica à vista sem cobrir o modal, e o Concluir funciona`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openAcervo(page);
      await guidesBtn(page).click();
      await card(page)
        .getByRole('button', { name: /^Subir uma peça nova/ })
        .click();
      await page.getByRole('button', { name: 'Nova peça' }).click();
      await expect(dialog(page)).toBeVisible();
      await expect(dialogLive(page)).toHaveText('Passo 2 de 5: Envie o arquivo na janela da peça');
      // Abaixo de ~992 px o cartão do menu cruzaria o modal de 560 px centrado: não sobe.
      expect(await expectStepBesideDialog(page)).toBe(raises);

      await dialog(page).getByRole('button', { name: 'Concluir' }).click();
      await expect(dialog(page)).toBeHidden();
      await expect(status(page)).toHaveText('Passo 2 de 5');
      // Sem a faixa, a área que rola não reserva mais espaço para ela.
      await expect.poll(() => dialogScrollPadding(page)).toBe('');
    });
  }

  // Medido: no passo 5 o cartão tem ~446px e começa em ~130px; cabe em 720 e 768 de altura. Em
  // 520 não caberia (a base passaria da tela): fica a faixa do modal.
  for (const { width, height, raises } of [
    { width: 1280, height: 720, raises: true },
    { width: 1366, height: 768, raises: true },
    { width: 1280, height: 520, raises: false },
  ]) {
    test(`${width}×${height}, passo 5 da peça nova com a dica: o cartão só sobe se couber inteiro`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await openAcervo(page);
      await guidesBtn(page).click();
      await card(page)
        .getByRole('button', { name: /^Subir uma peça nova/ })
        .click();
      await page.getByRole('button', { name: 'Nova peça' }).click();
      await dialog(page)
        .locator('[data-field="file"]')
        .setInputFiles({ name: 'peca.png', mimeType: 'image/png', buffer: TINY_PNG });
      await expect(page.locator('[data-toast]')).toContainText('Arquivo enviado', {
        timeout: UPLOAD_DONE_TIMEOUT,
      });
      await dialog(page).locator('[data-field="title"]').fill('Zine do guia');
      await expect(status(page)).toHaveText('Passo 5 de 5');
      await expect(card(page).locator('.is-current .guide__hint')).toContainText(
        'Depois confira a Data'
      );
      // Por cima, inteiro e sem corte; senão, a faixa do modal.
      expect(await expectStepBesideDialog(page)).toBe(raises);
    });
  }

  test('375×667 com um guia ativo: a última peça e a barra do pé não ficam atrás do cartão', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await openAcervo(page);
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Mudar a ordem no site/ })
      .click();
    await expect(status(page)).toHaveText('Passo 1 de 3');
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const last = page.locator('[data-list] tr[data-item]').last();
    const cardBox = (await card(page).boundingBox()) as Box;
    for (const el of [last, page.locator('.board__statusbar')]) {
      const box = (await el.boundingBox()) as Box;
      expect(box.y + box.height).toBeLessThanOrEqual(cardBox.y);
    }
    const id = await last.getAttribute('data-item');
    await last.click();
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).locator('[data-dialog-body]')).toContainText(`id: ${id}`);
    await expect(status(page)).toHaveText('Passo 2 de 3');
  });

  test('a janela muda de tamanho com o modal aberto: o cartão é medido de novo', async ({
    page,
  }) => {
    await openAcervo(page);
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Subir uma peça nova/ })
      .click();
    await page.getByRole('button', { name: 'Nova peça' }).click();
    const raised = () => isRaised(page);
    await expect.poll(raised).toBe(true);
    const width = () =>
      card(page).evaluate((el) => (el as HTMLElement).style.getPropertyValue('--guide-width'));
    const measured = await width();
    expect(measured).toMatch(/^\d+(\.\d+)?px$/);

    // Uma medida velha (aqui forçada) é refeita quando a janela muda de tamanho.
    await card(page).evaluate((el) =>
      (el as HTMLElement).style.setProperty('--guide-width', '1px')
    );
    await page.setViewportSize({ width: 1300, height: 820 });
    await expect.poll(width).toBe(measured);
    await expect.poll(raised).toBe(true);

    // Estreita: o cartão desce (cobriria o Concluir). Larga de novo: sobe outra vez.
    await page.setViewportSize({ width: 700, height: 800 });
    await expect.poll(raised).toBe(false);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect.poll(raised).toBe(true);
  });

  test('sem o catálogo carregado, escolher uma tarefa diz que o Acervo está carregando', async ({
    page,
  }) => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await mockCatalogApi(page);
    await page.route('**/api/catalogs/archive', async (route) => {
      await gate;
      await route.fallback();
    });
    await page.goto('/admin');
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Subir uma peça nova/ })
      .click();
    await expect(status(page)).toHaveText('O Acervo ainda está carregando.');
    await expect(navLive(page)).toHaveText('O Acervo ainda está carregando.');

    release();
    await expect(page.locator('[data-list] tr[data-item]').first()).toBeVisible();
    await card(page)
      .getByRole('button', { name: /^Subir uma peça nova/ })
      .click();
    await expect(status(page)).toHaveText('Passo 1 de 5');
  });
  test('a carga do catálogo falhou: escolher uma tarefa diz isso, não "carregando"', async ({
    page,
  }) => {
    await mockCatalogApi(page);
    await page.route('**/api/catalogs/archive', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"R2 fora"}' })
    );
    await page.goto('/admin');
    await expect(page.locator('.board__error')).toBeVisible();
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Subir uma peça nova/ })
      .click();
    await expect(status(page)).toHaveText('Não consegui carregar o Acervo. Recarregue a página.');
    await expect(navLive(page)).toHaveText('Não consegui carregar o Acervo. Recarregue a página.');
  });

  test('navegador sem Popover API: o Acervo carrega e o guia segue, sem erro na página', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      // Como um navegador antigo: sem `showPopover` (o `:popover-open` também não existiria).
      Reflect.deleteProperty(HTMLElement.prototype, 'showPopover');
    });
    await openAcervo(page);
    await guidesBtn(page).click();
    await card(page)
      .getByRole('button', { name: /^Subir uma peça nova/ })
      .click();
    await page.getByRole('button', { name: 'Nova peça' }).click();
    await expect(dialog(page)).toBeVisible();
    await expect(status(page)).toHaveText('Passo 2 de 5');
    await expect(dialogLive(page)).toHaveText('Passo 2 de 5: Envie o arquivo na janela da peça');
    // Tela larga, mas o cartão não sobe sem a Popover API: o passo fica na faixa do modal.
    expect(await expectStepBesideDialog(page)).toBe(false);
    await dialog(page).getByRole('button', { name: 'Concluir' }).click();
    await expect(dialog(page)).toBeHidden();
    expect(errors).toEqual([]);
  });
});
