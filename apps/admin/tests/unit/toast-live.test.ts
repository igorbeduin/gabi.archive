// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showToast, TOAST_LIVE_DELAY_MS, toastLiveRegion } from '../../src/lib/board-ui';

/** O markup do `BoardToast` e do `AdminDialog` (#579): o popover visual e as duas regiões fixas. */
function board(): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = `
    <dialog><div class="admin-dialog__body"></div>
      <p data-toast-live="dialog" role="status" aria-live="polite" aria-atomic="true"></p>
    </dialog>
    <div class="board__toast" data-toast aria-hidden="true" popover="manual"></div>
    <p data-toast-live="board" role="status" aria-live="polite" aria-atomic="true"></p>`;
  document.body.append(root);
  return root;
}

const live = (root: HTMLElement, where: 'board' | 'dialog') =>
  root.querySelector<HTMLElement>(`[data-toast-live="${where}"]`);

describe('região viva do toast (#579)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('sem modal fala a região do quadro; com o modal aberto, a do modal', () => {
    const root = board();
    expect(toastLiveRegion(root)).toBe(live(root, 'board'));
    root.querySelector('dialog')?.setAttribute('open', '');
    expect(toastLiveRegion(root)).toBe(live(root, 'dialog'));
  });

  it('com mais de um modal aberto, fala o último na ordem do documento', () => {
    const root = board();
    root.querySelector('dialog')?.setAttribute('open', '');
    const second = document.createElement('dialog');
    second.setAttribute('open', '');
    second.innerHTML = '<p data-toast-live="dialog" role="status" aria-live="polite"></p>';
    root.append(second);
    expect(toastLiveRegion(root)).toBe(second.querySelector('[data-toast-live]'));
  });

  it('o popover mostra na hora; a região esvazia e recebe o texto depois da pausa', () => {
    const root = board();
    showToast(root, 'Falha ao salvar.', 'error');
    const toast = root.querySelector<HTMLElement>('[data-toast]');
    expect(toast?.textContent).toBe('Falha ao salvar.');
    expect(toast?.dataset.state).toBe('error');
    expect(toast?.classList.contains('is-visible')).toBe(true);
    expect(live(root, 'board')?.textContent).toBe('');
    vi.advanceTimersByTime(TOAST_LIVE_DELAY_MS);
    expect(live(root, 'board')?.textContent).toBe('Falha ao salvar.');
    // A região não muda de politeness por mensagem (#403).
    expect(live(root, 'board')?.getAttribute('aria-live')).toBe('polite');
  });

  it('a mesma mensagem duas vezes passa pelo vazio entre as duas', async () => {
    const root = board();
    const region = live(root, 'board') as HTMLElement;
    const seen: string[] = [];
    const record = new MutationObserver(() => seen.push(region.textContent ?? ''));
    record.observe(region, { childList: true, characterData: true, subtree: true });
    // Cada passo espera a entrega do observer (microtarefa), como o leitor de tela entre tarefas.
    const settle = () => new Promise<void>((resolve) => queueMicrotask(resolve));
    showToast(root, 'Salvo no R2.', 'success');
    await settle();
    vi.advanceTimersByTime(TOAST_LIVE_DELAY_MS);
    await settle();
    showToast(root, 'Salvo no R2.', 'success');
    await settle();
    vi.advanceTimersByTime(TOAST_LIVE_DELAY_MS);
    await settle();
    record.disconnect();
    // A região já começa vazia: o primeiro esvaziar não muda nada.
    expect(seen).toEqual(['Salvo no R2.', '', 'Salvo no R2.']);
  });

  it('duas mensagens seguidas: só a última chega, e a outra região fica vazia', () => {
    const root = board();
    showToast(root, 'Ordem atualizada.', 'success');
    root.querySelector('dialog')?.setAttribute('open', '');
    showToast(root, 'Esta é a primeira peça da lista.', 'success');
    vi.advanceTimersByTime(TOAST_LIVE_DELAY_MS);
    expect(live(root, 'dialog')?.textContent).toBe('Esta é a primeira peça da lista.');
    expect(live(root, 'board')?.textContent).toBe('');
  });
});
