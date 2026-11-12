import { type Localized, setLocalized } from '../locale.ts';

/**
 * Texto que a pasta declara (só PT) por cima do salvo no R2: vence no PT e
 * mantém o EN traduzido no admin, como o `setLocalized` do admin (ADR 013, #91).
 */
export function declaredOver(
  saved: Localized<string> | undefined,
  declared: string
): Localized<string> {
  return saved === undefined ? declared : setLocalized(saved, 'pt', declared);
}
