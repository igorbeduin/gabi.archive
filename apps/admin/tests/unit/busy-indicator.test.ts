// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showToast, TOAST_LIVE_DELAY_MS } from '../../src/lib/board-ui';
import { syncBusyButton, withUploadIndicator } from '../../src/lib/table-board';

// O reindex do `db.json` vai à rede; aqui nenhum teste salva.
vi.mock('../../src/lib/index-update', () => ({ reindexAfterSave: vi.fn(async () => {}) }));

/** Um quadro com o `BoardToast` (#579), um botão e um campo de arquivo no rótulo. */
function board() {
  const root = document.createElement('div');
  root.innerHTML = `
    <button type="button" class="board__btn" data-action="save">Salvar</button>
    <label class="edit-form__label">Trocar arquivo<input type="file" data-field="file" /></label>
    <div class="board__toast" data-toast aria-hidden="true"></div>
    <p data-toast-live="board" role="status" aria-live="polite" aria-atomic="true"></p>`;
  document.body.append(root);
  const q = <T extends HTMLElement>(selector: string) => root.querySelector(selector) as T;
  return {
    root,
    button: q<HTMLButtonElement>('[data-action="save"]'),
    label: q<HTMLLabelElement>('label'),
    field: q<HTMLInputElement>('[data-field="file"]'),
    live: q<HTMLElement>('[data-toast-live="board"]'),
  };
}

/** Uma tarefa que só termina quando o teste manda. */
function deferred() {
  let resolve = () => {};
  let reject = (_err: Error) => {};
  const promise = new Promise<void>((ok, fail) => {
    resolve = () => ok();
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('syncBusyButton (#794)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('anuncia o início uma vez só, e o sync repetido não recria o indicador', () => {
    const { button, live } = board();
    syncBusyButton(button, 'Salvando…', 'Salvar');
    const spinner = button.querySelector('.busy-spinner');
    expect(spinner).not.toBeNull();
    expect(button.getAttribute('aria-busy')).toBe('true');
    vi.advanceTimersByTime(TOAST_LIVE_DELAY_MS);
    expect(live.textContent).toBe('Salvando…');

    // A pessoa digita durante o save: o quadro chama o sync de novo.
    live.textContent = '';
    syncBusyButton(button, 'Salvando…', 'Salvar 2 alterações');
    vi.advanceTimersByTime(TOAST_LIVE_DELAY_MS);
    expect(live.textContent).toBe('');
    expect(button.querySelector('.busy-spinner')).toBe(spinner);

    syncBusyButton(button, null, 'Salvar');
    expect(button.textContent).toBe('Salvar');
    expect(button.hasAttribute('aria-busy')).toBe(false);
    expect(button.style.minWidth).toBe('');
  });

  it('o toast do resultado antes da pausa cancela o anúncio do início', () => {
    const { root, button, live } = board();
    const seen: string[] = [];
    new MutationObserver(() => seen.push(live.textContent ?? '')).observe(live, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    syncBusyButton(button, 'Salvando…', 'Salvar');
    showToast(root, 'Salvo no R2.', 'success');
    vi.advanceTimersByTime(TOAST_LIVE_DELAY_MS * 2);
    return Promise.resolve().then(() => {
      expect(live.textContent).toBe('Salvo no R2.');
      expect(seen).not.toContain('Salvando…');
    });
  });
});

describe('withUploadIndicator (#794)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('tarefa que rejeita: a nota e o aria-busy saem, o texto do rótulo volta e o erro propaga', async () => {
    const { label, field } = board();
    const task = deferred();
    const running = withUploadIndicator(field, [{ name: 'a.png' }], () => task.promise);
    expect(label.querySelector('[data-upload-busy]')?.textContent).toBe('Enviando…');
    // Na mesma linha do texto do rótulo, escondida do leitor de tela (o anúncio é da região viva).
    expect(label.querySelector('.busy-line')?.textContent).toBe('Trocar arquivoEnviando…');
    expect(label.querySelector('[data-upload-busy]')?.getAttribute('aria-hidden')).toBe('true');
    expect(label.getAttribute('aria-busy')).toBe('true');

    task.reject(new Error('Falha no upload.'));
    await expect(running).rejects.toThrow('Falha no upload.');
    expect(label.querySelector('[data-upload-busy]')).toBeNull();
    expect(label.querySelector('.busy-line')).toBeNull();
    expect(label.hasAttribute('aria-busy')).toBe(false);
    expect(label.firstChild?.textContent).toBe('Trocar arquivo');
  });

  it('dois envios no mesmo campo: uma nota só, que sai quando o último termina', async () => {
    const { label, field } = board();
    const first = deferred();
    const second = deferred();
    const a = withUploadIndicator(field, [{ name: 'a.png' }], () => first.promise);
    const b = withUploadIndicator(field, [{ name: 'b.png' }], () => second.promise);
    expect(label.querySelectorAll('[data-upload-busy]')).toHaveLength(1);

    first.resolve();
    await a;
    expect(label.querySelectorAll('[data-upload-busy]')).toHaveLength(1);
    expect(label.getAttribute('aria-busy')).toBe('true');

    second.resolve();
    await b;
    expect(label.querySelector('[data-upload-busy]')).toBeNull();
    expect(label.hasAttribute('aria-busy')).toBe(false);
    expect(label.textContent).toBe('Trocar arquivo');
  });

  it('rótulo que é o botão ("Enviar faixa"): o texto vira "Enviando…" e volta no fim', async () => {
    const root = document.createElement('div');
    root.innerHTML = `<label class="board__btn">Enviar faixa<input type="file" multiple /></label>
      <div data-toast></div><p data-toast-live="board"></p>`;
    document.body.append(root);
    const label = root.querySelector('label') as HTMLLabelElement;
    const field = root.querySelector('input') as HTMLInputElement;
    const task = deferred();
    const running = withUploadIndicator(
      field,
      [{ name: 'a.mp3' }, { name: 'b.mp3' }],
      () => task.promise
    );
    expect(label.textContent).toBe('Enviando…');
    expect(label.querySelector('input')).toBe(field);
    task.resolve();
    await running;
    expect(label.textContent).toBe('Enviar faixa');
    expect(label.querySelector('input')).toBe(field);
  });
});
