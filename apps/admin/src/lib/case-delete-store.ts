import { isProjectSlug } from '@gabi/catalog';

/**
 * Fila de deletes de case de Branding/Trabalhos guardada no navegador (#590). A fila do quadro
 * (`pendingCaseDeletes`) só existia na memória da aba: depois de um save parcial que pede para
 * recarregar, o documento do slug antigo ficava órfão no R2 (o defeito da #462 por outro caminho).
 *
 * Só o save escreve aqui, e só o que ele deixou para o próximo: o `localStorage` guarda fatos sobre
 * o R2 ("este slug ficou para trás"), não edições. Cada aba põe e tira os próprios slugs (sem
 * regravar a lista inteira), então duas abas abertas não apagam o que a outra guardou. Sem
 * `localStorage` (bloqueado ou cheio), o quadro funciona como antes, só com a fila da memória.
 */

/**
 * Um slug que o próximo save tira do bucket. `id`: o projeto que saiu dele trocando o slug, ou
 * `null` se o projeto foi apagado. `held`: o case desse projeto pode estar só neste slug (o slug
 * novo ainda não foi gravado); ao recarregar, o quadro o traz de volta em vez de apagá-lo.
 * `version`: a versão do documento que esta fila deixou no slug. Ao recarregar, só esse documento
 * é apagado ou trazido de volta: outro que alguém gravou depois no mesmo slug (a outra listagem,
 * outro navegador, o admin do beta) não é tocado.
 */
export type StoredCaseDelete = { slug: string; id: string | null; held: boolean; version: string };

/** Ids que, usados como chave de objeto, mexeriam no protótipo. */
const UNSAFE_IDS = new Set(['__proto__', 'constructor', 'prototype']);

const storageKey = (category: string) => `gabi-admin:case-deletes:${category}`;

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function isEntry(value: unknown): value is StoredCaseDelete {
  const entry = value as Partial<StoredCaseDelete> | null;
  return (
    typeof entry?.slug === 'string' &&
    isProjectSlug(entry.slug) &&
    (entry.id === null ||
      (typeof entry.id === 'string' && entry.id !== '' && !UNSAFE_IDS.has(entry.id))) &&
    typeof entry.held === 'boolean' &&
    typeof entry.version === 'string' &&
    entry.version !== ''
  );
}

/** O que os saves deixaram para esta listagem; lixo no `localStorage` vira lista vazia. */
export function readStoredCaseDeletes(category: string): StoredCaseDelete[] {
  try {
    const raw: unknown = JSON.parse(storage()?.getItem(storageKey(category)) ?? '[]');
    return Array.isArray(raw) ? raw.filter(isEntry) : [];
  } catch {
    return [];
  }
}

/** Põe (ou troca) `set` e tira `remove`, sem mexer nos outros slugs guardados. */
export function updateStoredCaseDeletes(
  category: string,
  set: readonly StoredCaseDelete[],
  remove: readonly string[] = []
): void {
  const store = storage();
  if (!store) {
    return;
  }
  const entries = new Map(readStoredCaseDeletes(category).map((entry) => [entry.slug, entry]));
  for (const slug of remove) {
    entries.delete(slug);
  }
  for (const entry of set) {
    entries.set(entry.slug, entry);
  }
  try {
    if (entries.size === 0) {
      store.removeItem(storageKey(category));
    } else {
      store.setItem(storageKey(category), JSON.stringify([...entries.values()]));
    }
  } catch {
    // Cota cheia ou bloqueada: fica só a fila da memória, como antes da #590.
  }
}
