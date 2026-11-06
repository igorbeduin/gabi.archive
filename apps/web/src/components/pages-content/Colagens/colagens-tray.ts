/**
 * Protótipos da zona das bandejas (#273): o dono escolhe uma das três pelo
 * `?bandeja=1|2|3` no `/colagens`. Sem parâmetro (ou com um valor que não
 * existe) vale a 1. Depois da escolha, este arquivo e o parâmetro saem, e só a
 * variante escolhida fica no CSS.
 */
export const TRAY_VARIANTS = [1, 2, 3] as const;

export type TrayVariant = (typeof TRAY_VARIANTS)[number];

export function trayVariant(param: string | null): TrayVariant {
  const value = Number(param);
  return (TRAY_VARIANTS as readonly number[]).includes(value) ? (value as TrayVariant) : 1;
}
