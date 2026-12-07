/**
 * Seção de cada tela do admin (#541, tema "Colagem"): o `AdminLayout` põe o valor em
 * `data-section` no `<body>`. Até a #748 o CSS dava a cor da seção por ele; agora as seções do
 * painel são pretas e sem halo, e o atributo só nomeia a tela. Os valores são os mesmos `data-nav`
 * dos itens do menu.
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
