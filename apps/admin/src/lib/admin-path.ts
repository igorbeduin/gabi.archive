/**
 * Caminho da tela sem as barras do fim (`/admin/` → `/admin`); só barras, ou vazio, vira `/`.
 *
 * Laço em vez de `replace(/\/+$/, '')` (#645): sem âncora no início, a expressão é quadrática num
 * caminho como `/////…/a`, e o caminho vem da URL.
 */
export function adminPathOf(pathname: string): string {
  let end = pathname.length;
  while (end > 0 && pathname[end - 1] === '/') {
    end -= 1;
  }
  return pathname.slice(0, end) || '/';
}
