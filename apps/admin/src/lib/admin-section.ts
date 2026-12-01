/**
 * Seção de cada tela do admin (#541, tema "Colagem"): o `AdminLayout` põe o valor em
 * `data-section` no `<body>`, e o CSS (`dashboard.scss`, mapa `$admin-sections`) define a cor da
 * tela em `--admin-section`. Os valores são os mesmos `data-nav` dos itens do menu.
 */
import { adminPathOf } from './admin-path';

export type AdminSection =
  | 'archive'
  | 'colagens'
  | 'branding'
  | 'trabalhos'
  | 'music'
  | 'site'
  | 'limpeza';

/** Primeiro segmento depois de `/admin/` → seção. O case (`/admin/showcase…`) é de Trabalhos. */
const SECTION_BY_SEGMENT: Readonly<Record<string, AdminSection>> = {
  colagens: 'colagens',
  branding: 'branding',
  trabalhos: 'trabalhos',
  showcase: 'trabalhos',
  music: 'music',
  site: 'site',
  limpeza: 'limpeza',
};

/** Seção da rota. `/admin` é o Acervo; rota desconhecida fica no neutro (`limpeza`). */
export function adminSectionOf(pathname: string): AdminSection {
  const path = adminPathOf(pathname);
  if (path === '/admin' || path === '/') {
    return 'archive';
  }
  const segment = path.match(/^\/admin\/([^/]+)/)?.[1] ?? '';
  return SECTION_BY_SEGMENT[segment] ?? 'limpeza';
}
