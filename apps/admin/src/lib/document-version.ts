/**
 * Versão de um documento do banco (#93): SHA-256 do JSON com as chaves em
 * ordem, para que a mesma lista dê a mesma versão no browser e na Function.
 *
 * A board guarda a versão do que carregou e o save a manda junto; se o R2 já
 * tem outra (uma aba mais nova salvou e apagou as mídias que saíram), o save é
 * recusado sem gravar nada: regravar o documento velho apontaria o site para
 * objetos que não existem mais.
 */

/** `null` = o documento não existia quando a board carregou. */
export type BaseVersion = string | null;

export const BASE_VERSION_HEADER = 'x-base-version';
/** Valor do header quando a board carregou sem o documento (404). */
export const ABSENT_VERSION = 'none';

export const STALE_DOCUMENT_ERROR = 'A lista mudou em outra aba. Recarregue antes de salvar.';

function sortKeys(_key: string, value: unknown): unknown {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0
      )
    );
  }
  return value;
}

export async function documentVersion(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value, sortKeys));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function baseVersionHeader(base: BaseVersion): Record<string, string> {
  return { [BASE_VERSION_HEADER]: base === null ? ABSENT_VERSION : base };
}
