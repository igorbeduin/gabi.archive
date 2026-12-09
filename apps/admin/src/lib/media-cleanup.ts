import { fetchOrphanMedia, pruneMedia } from '@lib/admin-api';
import { escapeHtml, showToast } from '@lib/board-ui';
import { syncBusyButton } from '@lib/table-board';

/** Lotes menores que o limite do prune (1000), para caber nas leituras + delete. */
const BATCH = 500;

function byPrefix(keys: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const key of keys) {
    const prefix = key.split('/')[0] ?? key;
    counts.set(prefix, (counts.get(prefix) ?? 0) + 1);
  }
  return [...counts].map(([prefix, n]) => `${prefix}/: ${n}`).join('\n');
}

/**
 * Limpeza única dos órfãos acumulados (#60): lista o que o banco não usa e
 * apaga só depois de confirmar. O servidor confere a referência de novo.
 */
export function mountMediaCleanup(root: HTMLElement): void {
  const listEl = root.querySelector('[data-list]');
  const countEl = root.querySelector('[data-total-count]');
  const scanBtn = root.querySelector('[data-action="scan"]');
  const pruneBtn = root.querySelector('[data-action="prune"]');
  let orphans: string[] = [];
  /** O que está em andamento: o botão em uso diz "Buscando…" ou "Apagando…" (#794). */
  let busy: 'scan' | 'prune' | null = null;

  function render() {
    if (countEl) {
      countEl.textContent = String(orphans.length);
    }
    if (listEl) {
      listEl.innerHTML = orphans.map((key) => `<li>${escapeHtml(key)}</li>`).join('');
    }
    syncButtons();
  }

  function syncButtons() {
    if (pruneBtn instanceof HTMLButtonElement) {
      pruneBtn.disabled = busy !== null || orphans.length === 0;
      syncBusyButton(
        pruneBtn,
        busy === 'prune' ? 'Apagando…' : null,
        orphans.length ? `Apagar ${orphans.length}` : 'Apagar'
      );
    }
    if (scanBtn instanceof HTMLButtonElement) {
      scanBtn.disabled = busy !== null;
      syncBusyButton(scanBtn, busy === 'scan' ? 'Buscando…' : null, 'Procurar órfãos');
    }
  }

  async function scan() {
    busy = 'scan';
    render();
    try {
      orphans = (await fetchOrphanMedia()).orphans;
      showToast(
        root,
        orphans.length ? `${orphans.length} órfão(s) encontrados.` : 'Nenhum órfão.',
        'success'
      );
    } catch (err) {
      showToast(root, err instanceof Error ? err.message : 'Falha ao listar o bucket.', 'error');
    } finally {
      busy = null;
      render();
    }
  }

  async function prune() {
    const question = `Apagar ${orphans.length} arquivo(s) do bucket? Não dá para desfazer.\n\n${byPrefix(orphans)}`;
    if (!window.confirm(question)) {
      return;
    }
    busy = 'prune';
    render();
    let deleted = 0;
    const left: string[] = [];
    try {
      for (let i = 0; i < orphans.length; i += BATCH) {
        const batch = orphans.slice(i, i + BATCH);
        try {
          const result = await pruneMedia(batch);
          deleted += result.deleted.length;
          left.push(...result.kept, ...result.failed);
        } catch {
          left.push(...batch);
        }
      }
      orphans = left;
      showToast(
        root,
        left.length
          ? `${deleted} apagado(s); ${left.length} ficaram (em uso agora ou com erro).`
          : `${deleted} apagado(s).`,
        left.length ? 'error' : 'success',
        10000
      );
    } finally {
      busy = null;
      render();
    }
  }

  root.addEventListener('click', (event) => {
    const action = (event.target as HTMLElement)
      .closest('[data-action]')
      ?.getAttribute('data-action');
    if (action === 'scan') {
      void scan();
    }
    if (action === 'prune') {
      void prune();
    }
  });
  render();
}
