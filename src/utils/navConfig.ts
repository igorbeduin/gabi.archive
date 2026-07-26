export type NavStyle = 'style-a' | 'style-b';

export interface NavConfig {
  style: NavStyle;
  isHidden: boolean;
}

// Configuração padrão caso a rota não esteja mapeada
const defaultConfig: NavConfig = {
  style: 'style-a',
  isHidden: false,
};

// Mapeamento estrito de rotas exatas
const routeConfigMap: Record<string, NavConfig> = {
  '/': { style: 'style-a', isHidden: false },
  '/archive': { style: 'style-b', isHidden: false },
  '/branding': { style: 'style-a', isHidden: false },
  '/selecionados': { style: 'style-a', isHidden: false },
  '/about': { style: 'style-b', isHidden: false },
  '/contact': { style: 'style-a', isHidden: true },
};

/**
 * Retorna a configuração de navegação com base no pathname atual.
 */
export function getNavConfig(pathname: string): NavConfig {
  const normalizedPath = pathname.length > 1 && pathname.endsWith('/') 
    ? pathname.slice(0, -1) 
    : pathname;

  // Lida com rotas dinâmicas como /case/slug
  if (normalizedPath.startsWith('/case/')) {
    return { style: 'style-a', isHidden: false };
  }

  return routeConfigMap[normalizedPath] || defaultConfig;
}
