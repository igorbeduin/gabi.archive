import { type Localized, localize, setLocalized } from '../locale.ts';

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

/**
 * Alt salvo no R2, a menos que seja um que o ingest gerou de um título antigo
 * (`derivedBefore`: do título salvo ou do nome do arquivo/pasta): esse acompanha
 * o título novo (`derivedNow`) e mantém o EN. Sem isso, trocar o título
 * congelaria os alts gerados (#91).
 */
export function savedOrDerived(
  saved: Localized<string> | undefined,
  derivedBefore: (string | undefined)[],
  derivedNow: string
): Localized<string> {
  if (saved === undefined) {
    return derivedNow;
  }
  return derivedBefore.includes(localize(saved, 'pt'))
    ? setLocalized(saved, 'pt', derivedNow)
    : saved;
}
