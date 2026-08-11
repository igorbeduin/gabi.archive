# Tech Spec M4-07: Integração de Assets e Placeholders

## Objetivo
Integrar os assets de mídia reais (imagens, vídeos, GIFs) do diretório `~/Projects/gabi.archive/assets/` no projeto, convertendo formatos pesados conforme a estratégia documentada no Hub. Implementar placeholders de carregamento (skeleton/blur) para evitar layout shifts.

## Pré-requisitos
- [ ] M4-04 completo (Archive com ArchiveItems esperando imagens)
- [ ] M4-05 completo (ProjectCards esperando vídeos de preview)
- [ ] M4-06 completo (Showcase esperando mídias de case)

## Referências
- [PROJECT_HUB.md — Estratégia de Assets](../../../Projects/gabi.archive/PROJECT_HUB.md)
- Assets originais: `~/Projects/gabi.archive/assets/`

---

## Instruções de Implementação

### Passo 1: Auditoria de Assets

Mapear todos os assets disponíveis e determinar destino:

| Asset Original | Formato | Tamanho | Destino | Conversão |
|----------------|---------|---------|---------|-----------|
| `flores_video.gif` | GIF | 21MB | Vídeo de hover | → WebM/MP4 |
| `flores_video-3.gif` | GIF | 5.7MB | Vídeo de hover | → WebM/MP4 |
| `gif gabi.gif` | GIF | 4.5MB | Home / Showcase | → WebM/MP4 |
| `chaveiro.png` | PNG | 748KB | Archive / Showcase | → WebP |
| `coelho_*.png` | PNG | ~125KB | Archive | → WebP |
| `estrelinha.png` | PNG | 27KB | Decorativo | OK (pequeno) |
| `g.png` | PNG | 70KB | Logo / Ícone | OK (pequeno) |
| `panel.png` | PNG | 774KB | Showcase | → WebP |
| `polaroid.png` | PNG | 653KB | Archive / Showcase | → WebP |
| `relogio.png` | PNG | 324KB | Archive | → WebP |
| `video gabi` | ? | 5.2MB | Verificar formato | → MP4 |
| `digitalizacoes_coisas.psd` | PSD | 34MB | Exportar slices | Exportação manual |
| `assets/portfolio/*` | Variado | ? | Showcase por case | Mapear por tela |

### Passo 2: Pipeline de Conversão

#### GIF → MP4/WebM
```bash
# Converter GIFs pesados para MP4 (H.264, compatibilidade universal)
ffmpeg -i flores_video.gif -movflags faststart -pix_fmt yuv420p -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2" public/videos/flores.mp4

# Opcional: WebM para navegadores modernos (melhor compressão)
ffmpeg -i flores_video.gif -c:v libvpx-vp9 -crf 30 -b:v 0 public/videos/flores.webm
```

#### PNG → WebP
```bash
# Converter imagens grandes para WebP
for img in chaveiro.png panel.png polaroid.png relogio.png; do
  cwebp -q 85 "$img" -o "public/images/${img%.png}.webp"
done
```

### Passo 3: Componente de Imagem Responsiva

Criar `src/components/ResponsiveImage/ResponsiveImage.astro` para servir WebP com fallback:

```astro
---
interface Props {
  src: string;           // Caminho base (sem extensão)
  alt: string;
  width?: number;
  height?: number;
  loading?: 'lazy' | 'eager';
  class?: string;
}

const {
  src,
  alt,
  width,
  height,
  loading = 'lazy',
  class: className,
} = Astro.props;
---

<picture>
  <source srcset={`${src}.webp`} type="image/webp" />
  <source srcset={`${src}.avif`} type="image/avif" />
  <img
    src={`${src}.png`}
    alt={alt}
    width={width}
    height={height}
    loading={loading}
    decoding="async"
    class={className}
  />
</picture>
```

### Passo 4: Placeholder / Skeleton de Carregamento

Usar CSS blur-up para imagens lazy-loaded:

```scss
// Em global.scss ou componente específico
.placeholder-blur {
  background: linear-gradient(135deg, rgba($color-bg-light, 0.3), rgba($color-bg-light, 0.1));
  backdrop-filter: blur(20px);
  animation: placeholder-pulse 1.5s ease-in-out infinite;
}

@keyframes placeholder-pulse {
  0%, 100% { opacity: 0.6; }
  50% { opacity: 1; }
}

// Imagem carregada: remover placeholder
img[data-loaded="true"] + .placeholder-blur {
  display: none;
}
```

### Passo 5: Organização Final de Assets

```
public/
├── fonts/                 ← Fontes TTF
├── images/
│   ├── archive/           ← Itens do acervo (WebP)
│   ├── showcase/          ← Mídias de cases organizadas por slug
│   │   ├── leticia-piercer/
│   │   ├── langart/
│   │   └── ...
│   ├── flor-menu.png      ← Ícone do NavMenu
│   └── ...
└── videos/
    ├── hover/             ← Vídeos de preview para VideoHoverTrigger
    │   ├── leticia.mp4
    │   ├── langart.mp4
    │   └── ...
    └── showcase/          ← Vídeos de case (autoplay no Showcase)
        ├── leticia-piercer/
        └── ...
```

---

## Decisões de Design

### Por que `<picture>` com fallback e não apenas WebP?
Safari em versões mais antigas não suportava WebP. Embora o suporte hoje seja quase universal, o fallback PNG garante compatibilidade. AVIF é incluído como opção de compressão superior.

### Placeholders vs. Skeleton UI
O blur-up é mais adequado que skeleton screens para um portfólio visual. Retângulos cinzentos piscando destoariam da estética imersiva.

---

## Requisitos de Teste (TDD)
- [ ] O `project-developer` DEVE escrever os testes especificados na Milestone 3 (se aplicável a esta spec) ANTES de iniciar a codificação.
- [ ] O código só é considerado pronto quando os testes passarem.

## Critérios de Aceite
- [ ] Todos os GIFs > 1MB foram convertidos para MP4/WebM
- [ ] Imagens > 500KB foram convertidas para WebP
- [ ] Cada case do Showcase tem seus assets organizados em subpasta por slug
- [ ] O componente `ResponsiveImage` serve WebP com fallback PNG
- [ ] Imagens usam `loading="lazy"` e `decoding="async"`
- [ ] Placeholders de carregamento são visíveis durante o lazy-load
- [ ] O tamanho total de `public/` (sem fontes) é < 50MB após conversões
- [ ] Nenhum asset exibe layout shift (CLS) ao carregar (dimensões width/height definidas)

---

## Estado Final (auditoria de 02/08/2026)

**Entregue parcialmente.** `ResponsiveImage.astro` existe e entrega `<picture>` com WebP e fallback PNG, mais um placeholder desfocado durante o carregamento. Os assets reais foram integrados em `public/`.

Notas de implementação:

- **A conversão de GIF para MP4 não aconteceu.** O critério "todos os GIFs > 1MB convertidos" **não foi cumprido**: as prévias de hover e a mídia da home continuam em GIF. Ver [ADR 007](../../architecture/007-background-media-format.md).
- **Não há AVIF.** A spec previa `<source type="image/avif">`; o componente entrega apenas WebP e PNG.
- **O pipeline não é automatizado.** `scripts/optimize-assets.js` existe, mas **não está ligado a nenhum script npm** e tem o diretório de origem cravado como caminho absoluto da máquina do autor (`/home/igorbeduin/Projects/gabi.archive/assets`). Foi executado manualmente uma vez. Ele também depende de `sharp`, que não estava declarado no `package.json` e funcionava por acaso, como dependência transitiva do Astro — corrigido na auditoria.
- **Dimensões não são passadas** na maioria das chamadas de `ResponsiveImage`, o que deixa o CLS sem proteção (ver M5-02).
- **Assets órfãos.** Sete arquivos MP4 em `public/videos/` e quatro PNG na raiz de `public/images/` não são referenciados por nenhum arquivo de `src/`. São resíduo da abordagem anterior e de cópias manuais. A remoção não foi executada — apagar mídia versionada é irreversível sem consulta — e está na Milestone 7.
- **Correção aplicada na auditoria:** os imports de módulos nativos do Node no script passaram a usar o protocolo `node:`, deixando o `npm run lint` sem apontamentos.
