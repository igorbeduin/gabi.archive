/**
 * Site i18n (#70, ADR 014): PT without prefix, EN under `/en`, same slugs.
 *
 * Pure helpers (no `astro:*` imports) so the middleware, the components and
 * the client scripts share them. Database content is translated by
 * `localizeDocument` (ADR 013); this file holds only UI strings.
 */
// Subpath sem zod (#561): este arquivo vai para os scripts de cliente, e o barrel levaria o zod junto.
import { DEFAULT_LOCALE, LOCALES, type Locale } from '@gabi/catalog/locale';

export { DEFAULT_LOCALE, LOCALES, type Locale };

/** Manual choice from the PT/EN switch. Wins over `Accept-Language`. */
export const LOCALE_COOKIE = 'gabi-locale';
/** One year, in seconds. */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

const EN_PREFIX = '/en';

/** `'pt'` / `'en'`, or `null` for anything else (cookie values, data attributes). */
export function toLocaleOrNull(value: string | null | undefined): Locale | null {
  return value === 'pt' || value === 'en' ? value : null;
}

/**
 * Caminhos sem idioma: os internos (`/_…`) e os arquivos para buscadores (#547). Não são
 * redirecionados para `/en` nem variam com `Accept-Language`.
 */
const LOCALE_NEUTRAL_PATHS: ReadonlySet<string> = new Set(['/robots.txt', '/sitemap.xml']);

export function isLocaleNeutralPath(pathname: string): boolean {
  return pathname.startsWith('/_') || LOCALE_NEUTRAL_PATHS.has(pathname);
}

/** `/en` and `/en/…` are English; everything else is Portuguese. */
export function localeFromPath(pathname: string): Locale {
  return pathname === EN_PREFIX || pathname.startsWith(`${EN_PREFIX}/`) ? 'en' : 'pt';
}

/** Duas barras ou mais no começo do caminho. Âncora no início: linear em qualquer entrada. */
const LEADING_SLASHES = /^\/{2,}/;

/**
 * Caminho sem o prefixo do idioma: `/en/about` → `/about`, `/en` → `/`.
 *
 * As barras repetidas do começo viram uma só (#558): `/en//host` daria `//host`, que num `href` ou
 * num `Location` é outro site. O servidor já recebe o caminho com as barras juntas (Astro); no
 * navegador, o `window.location.pathname` as mantém.
 */
export function stripLocale(pathname: string): string {
  const path = localeFromPath(pathname) === 'pt' ? pathname : pathname.slice(EN_PREFIX.length);
  return path.replace(LEADING_SLASHES, '/') || '/';
}

/** Same page in `locale`: `localizePath('/about', 'en')` → `/en/about`. */
export function localizePath(pathname: string, locale: Locale): string {
  const base = stripLocale(pathname);
  // Sem locale (Storybook, sem middleware) vale o padrão.
  if (locale !== 'en') {
    return base;
  }
  return base === '/' ? EN_PREFIX : `${EN_PREFIX}${base}`;
}

/** Home in any locale (`/`, `/en`, `/en/`). */
export function isHomePath(pathname: string): boolean {
  // Só barras depois do idioma. Âncora nas duas pontas (#602): o `replace(/\/+$/, '')` de antes
  // era quadrático num caminho como `/////…/a`, e esta função roda no SSR de toda página.
  return /^\/*$/.test(stripLocale(pathname));
}

/**
 * Locale the browser prefers, from `Accept-Language`: the highest-weighted
 * tag decides (Portuguese → `pt`, any other language → `en`). `null` when the
 * header says nothing usable (absent, empty, only `*`).
 */
export function preferredLocale(acceptLanguage: string | null | undefined): Locale | null {
  if (!acceptLanguage) {
    return null;
  }
  let best: { tag: string; q: number } | null = null;
  for (const part of acceptLanguage.split(',')) {
    const [rawTag, ...params] = part.trim().split(';');
    const tag = rawTag?.trim().toLowerCase() ?? '';
    if (!tag || tag === '*') {
      continue;
    }
    const qParam = params.map((p) => p.trim()).find((p) => p.startsWith('q='));
    const q = qParam ? Number(qParam.slice(2)) : 1;
    if (!Number.isFinite(q) || q <= 0) {
      continue;
    }
    // Ties keep the first tag, as listed by the browser.
    if (!best || q > best.q) {
      best = { tag, q };
    }
  }
  if (!best) {
    return null;
  }
  return best.tag === 'pt' || best.tag.startsWith('pt-') ? 'pt' : 'en';
}

/**
 * Server-side redirect for a request to an unprefixed (PT) page: to `/en/…`
 * when the saved choice is EN, or, with no saved choice, when the browser is
 * not Portuguese. An explicit `/en/…` URL is never redirected back.
 * Returns the target path (+ query) or `null`.
 */
export function localeRedirect(input: {
  pathname: string;
  search?: string;
  cookie?: string | null;
  acceptLanguage?: string | null;
}): string | null {
  if (localeFromPath(input.pathname) !== DEFAULT_LOCALE || isLocaleNeutralPath(input.pathname)) {
    return null;
  }
  const target = toLocaleOrNull(input.cookie) ?? preferredLocale(input.acceptLanguage);
  if (target !== 'en') {
    return null;
  }
  return `${localizePath(input.pathname, 'en')}${input.search ?? ''}`;
}

/** `<html lang>`: the site's own regional tag in PT (`pt_BR` → `pt-BR`), `en` in EN. */
export function htmlLangOf(locale: Locale, siteLocale: string): string {
  return locale === 'en' ? 'en' : siteLocale.replace('_', '-');
}

/** `og:locale`: the site's tag in PT, `en_US` in EN. */
export function ogLocaleOf(locale: Locale, siteLocale: string): string {
  return locale === 'en' ? 'en_US' : siteLocale;
}

/** A menu item: `stacked` is the second line under `label` (Trabalhos / Selecionados). */
export type NavLabel = { label: string; stacked?: string };

export type NavKey =
  | 'home'
  | 'about'
  | 'archive'
  | 'colagens'
  | 'branding'
  | 'trabalhos'
  | 'contato';

export type UiStrings = {
  nav: Record<NavKey, NavLabel>;
  navMenu: { open: string; dialog: string; main: string };
  returnButton: { label: string };
  /** Nome acessível da casinha do canto, que leva à Home (#707). */
  homeButton: { label: string };
  skipLink: string;
  /** Selo do site beta (#515). */
  betaBadge: string;
  /** Texto oculto dos links que abrem em nova aba (#279), lido só pelo leitor de tela. */
  newTab: string;
  /**
   * Globo do idioma (#539). `switchTo` é o meio do nome acessível do link (#584, WCAG 2.5.3): o
   * nome começa pela sigla visível do idioma atual, "pt, mudar para English". O `LocaleSwitch`
   * monta o nome no conteúdo do link.
   */
  localeSwitch: { label: string; switchTo: string; names: Record<Locale, string> };
  pageTitles: Record<NavKey, string>;
  notFound: { title: string; heading: string };
  home: {
    /** Título oculto da Home (`<h1 class="visually-hidden">`), lido por leitor de tela e buscadores (#736). */
    heading: string;
    hint: string;
    /**
     * Botão oculto da abertura (#705), lido só pelo leitor de tela: leva ao estado "menu" quem não
     * tem os gestos de rolar (VoiceOver, TalkBack, NVDA e JAWS no modo de leitura).
     */
    showMenu: string;
    collage: string;
    /**
     * Rótulos da colagem (#706), em linhas de cima para baixo e em caixa alta, como no desenho do
     * Figma: DESIGNER / GRÁFICO e ARTISTA / MULTIMÍDIA.
     */
    labels: { graphicDesigner: readonly string[]; multimediaArtist: readonly string[] };
  };
  colagens: {
    description: string;
    heading: string;
    hint: string;
    reset: string;
    save: string;
    saving: string;
    saveError: string;
    titleLines: readonly string[];
    region: string;
    /** Título da bandeja retrô horizontal no celular em retrato (#105). */
    dockTitle: string;
    /** Prefixo acessível de cada miniatura na bandeja mobile ("Adicionar <peça>", #105). */
    addPiece: string;
    /** Tooltip dos gestos da roda ao segurar uma peça (#509): teclas e ações. */
    gestures: { scroll: string; shift: string; rotate: string; resize: string };
  };
  archive: {
    region: string;
    lightbox: string;
    close: string;
    images: string;
    /** Nome da descrição quando ela rola e entra na ordem do Tab (#483). */
    description: string;
    /** Verbo do `aria-label` de cada peça, seguido do texto da etiqueta (#405, #792): "Abrir 2026. <título>.". */
    open: string;
  };
  directory: { branding: string; trabalhos: string };
  about: { clients: string; branding: string; studies: string; work: string };
  /**
   * Nome fixo do botão da música (#559): o estado sai só do `aria-pressed`, padrão de botão
   * alternável. O nome não diz "on"/"off" nem a ação, para o leitor não anunciar o estado em dobro.
   */
  music: { label: string };
  /**
   * Card "Let’s talk!" da `/contato` (#268), o único contato do site (#540). O título vem do
   * portfólio, em inglês nos dois idiomas; os links mostram só o nome de cada contato. Os nomes
   * daqui são os padrões: cada um é trocado pelo rótulo do admin, quando preenchido (#714).
   */
  contactPage: {
    title: string;
    instagram: string;
    archiveInstagram: string;
    studioInstagram: string;
    email: string;
    /**
     * Nome (`aria-label` e `title`) do botão de ícone que copia o endereço na caixinha do e-mail
     * (#713, #776) e os avisos dele.
     */
    copyEmail: string;
    emailCopied: string;
    emailSelected: string;
  };
};

/**
 * UI strings. "Archive" and "Branding" are names in the design vocabulary and
 * never translate (#33). EN texts are drafts for Gabi to review.
 */
export const UI: Record<Locale, UiStrings> = {
  pt: {
    nav: {
      home: { label: 'Home' },
      about: { label: 'About me' },
      archive: { label: 'Archive' },
      colagens: { label: 'Colagens' },
      branding: { label: 'Branding' },
      trabalhos: { label: 'Trabalhos', stacked: 'Selecionados' },
      contato: { label: 'Contato' },
    },
    navMenu: {
      open: 'Abrir menu de navegação',
      dialog: 'Menu de navegação',
      main: 'Navegação principal',
    },
    returnButton: { label: 'Voltar' },
    homeButton: { label: 'Página inicial' },
    skipLink: 'Pular para o conteúdo',
    betaBadge: 'beta',
    newTab: '(abre em nova aba)',
    localeSwitch: {
      label: 'Idioma',
      switchTo: 'mudar para',
      names: { pt: 'Português', en: 'English' },
    },
    pageTitles: {
      home: 'Home',
      about: 'About Me',
      archive: 'Archive',
      colagens: 'Colagens',
      branding: 'Branding',
      trabalhos: 'Trabalhos Selecionados',
      contato: 'Contato',
    },
    notFound: { title: 'Não encontrado', heading: 'Esta página não existe.' },
    home: {
      heading: 'Gabi — Designer gráfico e artista multimídia',
      hint: '(˚｡* Fique à vontade para explorar todas as sessões ˚｡*)',
      showMenu: 'Ver o menu',
      collage: 'Colagem da Home',
      labels: {
        graphicDesigner: ['DESIGNER', 'GRÁFICO'],
        multimediaArtist: ['ARTISTA', 'MULTIMÍDIA'],
      },
    },
    colagens: {
      description: 'Monte uma colagem: arraste, gire e empilhe as peças de Gabi.',
      heading: 'Colagens',
      hint: '(° ｡ * Arraste as peças, gire e coloque por cima * ｡ °)',
      reset: 'recomeçar',
      save: 'salvar imagem',
      saving: 'salvando…',
      saveError: 'não deu, tente de novo',
      titleLines: ['Faça', 'Sua', 'Colagem'],
      region: 'Colagem interativa',
      dockTitle: 'peças — toque para colar',
      addPiece: 'Adicionar',
      gestures: { scroll: 'scroll', shift: 'shift', rotate: 'rotacionar', resize: 'redimensionar' },
    },
    archive: {
      region: 'Acervo',
      lightbox: 'Detalhe do item do acervo',
      close: 'Fechar',
      images: 'Imagens da peça',
      description: 'Descrição da peça',
      open: 'Abrir',
    },
    directory: { branding: 'Cases de Branding', trabalhos: 'Trabalhos selecionados' },
    about: { clients: 'Clientes', branding: 'Branding', studies: 'Estudos', work: 'Trabalhos' },
    music: { label: 'Música' },
    contactPage: {
      title: 'Let’s talk!',
      instagram: 'Instagram',
      archiveInstagram: 'Instagram do archive',
      studioInstagram: 'Instagram do estúdio',
      email: 'Email',
      copyEmail: 'Copiar e-mail',
      emailCopied: 'Copiado!',
      emailSelected: 'Endereço selecionado.',
    },
  },
  en: {
    nav: {
      home: { label: 'Home' },
      about: { label: 'About me' },
      archive: { label: 'Archive' },
      colagens: { label: 'Collages' },
      branding: { label: 'Branding' },
      trabalhos: { label: 'Selected', stacked: 'Works' },
      contato: { label: 'Contact' },
    },
    navMenu: {
      open: 'Open navigation menu',
      dialog: 'Navigation menu',
      main: 'Main navigation',
    },
    returnButton: { label: 'Back' },
    homeButton: { label: 'Home' },
    skipLink: 'Skip to content',
    betaBadge: 'beta',
    newTab: '(opens in a new tab)',
    localeSwitch: {
      label: 'Language',
      switchTo: 'switch to',
      names: { pt: 'Português', en: 'English' },
    },
    pageTitles: {
      home: 'Home',
      about: 'About Me',
      archive: 'Archive',
      colagens: 'Collages',
      branding: 'Branding',
      trabalhos: 'Selected Works',
      contato: 'Contact',
    },
    notFound: { title: 'Not found', heading: 'This page does not exist.' },
    home: {
      heading: 'Gabi — Graphic Designer and Multimedia Artist',
      hint: '(˚｡* Feel free to explore every section ˚｡*)',
      showMenu: 'Show menu',
      collage: 'Home collage',
      labels: {
        graphicDesigner: ['GRAPHIC', 'DESIGNER'],
        multimediaArtist: ['MULTIMEDIA', 'ARTIST'],
      },
    },
    colagens: {
      description: "Make a collage: drag, rotate and stack Gabi's pieces.",
      heading: 'Collages',
      hint: '(° ｡ * Drag the pieces, rotate them and stack them up * ｡ °)',
      reset: 'start over',
      save: 'save image',
      saving: 'saving…',
      saveError: 'that failed, try again',
      titleLines: ['Make', 'A', 'Collage'],
      region: 'Interactive collage',
      dockTitle: 'pieces — tap to place',
      addPiece: 'Add',
      gestures: { scroll: 'scroll', shift: 'shift', rotate: 'rotate', resize: 'resize' },
    },
    archive: {
      region: 'Archive',
      lightbox: 'Archive item detail',
      close: 'Close',
      images: 'Images of the piece',
      description: 'Description of the piece',
      open: 'Open',
    },
    directory: { branding: 'Branding cases', trabalhos: 'Selected works' },
    about: { clients: 'Clients', branding: 'Branding', studies: 'Studies', work: 'Work' },
    music: { label: 'Music' },
    contactPage: {
      title: 'Let’s talk!',
      instagram: 'Instagram',
      archiveInstagram: 'Archive Instagram',
      studioInstagram: 'Studio Instagram',
      email: 'Email',
      copyEmail: 'Copy email',
      emailCopied: 'Copied!',
      emailSelected: 'Address selected.',
    },
  },
};

/**
 * Rótulos do menu que são inglês de propósito nos dois idiomas (#279). "Home" e
 * "Branding" são empréstimos correntes em português e ficam de fora.
 */
const ENGLISH_NAV_KEYS: ReadonlySet<NavKey> = new Set(['about', 'archive']);

/**
 * `lang` de um texto de interface que é inglês nos dois idiomas (#279): `'en'` na
 * página PT, para o leitor de tela não o pronunciar como português; nada na EN,
 * onde o `<html lang>` já basta. O `<title>` não aceita marcação e fica sem.
 */
export function englishLangIn(locale: Locale | undefined): 'en' | undefined {
  return (locale ?? DEFAULT_LOCALE) === 'en' ? undefined : 'en';
}

/** `lang` do rótulo de menu `key` na página em `locale` (#279). */
export function navLangOf(key: NavKey, locale: Locale | undefined): 'en' | undefined {
  return ENGLISH_NAV_KEYS.has(key) ? englishLangIn(locale) : undefined;
}

/** Strings of `locale`; PT when it is missing (Storybook renders without the middleware). */
export function ui(locale: Locale | undefined): UiStrings {
  return UI[locale ?? DEFAULT_LOCALE] ?? UI[DEFAULT_LOCALE];
}

/** O outro idioma: o destino do globo do canto (#539). */
export function otherLocale(locale: Locale): Locale {
  return LOCALES.find((option) => option !== locale) ?? locale;
}

/**
 * `lang` de um texto do banco que caiu no português numa página em outro idioma (#758,
 * `isLocaleFallback` / `localeFallbacks` do catálogo): `'pt-BR'`, para o leitor de tela seguir o
 * português (WCAG 3.1.2). Um texto no idioma da página fica sem `lang` próprio.
 */
export function fallbackLang(fallback: boolean): 'pt-BR' | undefined {
  return fallback ? 'pt-BR' : undefined;
}
