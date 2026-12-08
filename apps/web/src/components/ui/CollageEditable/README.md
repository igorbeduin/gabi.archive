# CollageEditable

Astro-idiomatic “HOC”: a **wrapper component + default slot** plus a shared
client TS module. There is no React HOC — capabilities come from a JSON
`CollageEditorConfig` on each instance.

## Render bypass (performance)

SSR ships a **thin passthrough**: layout wrapper + slot + transform defaults,
`data-collage-config` JSON, **no** editor chrome (inputs / selects / Save).

**Play mode** (`initCollageEditable(root, { mode: 'play', persistKey? })`):

- Home landing: sticker stage (`#home-collage-stage`) — drag, rotate, stack.
  No persist. Pieces keep CSS sizes.
  Footer `HomeNavHint` / `HomeNav` stay **outside** the stage so they are not play pieces.

`/colagens` does **not** use CollageEditable. It composes `DragComposition` +
`RotateComposition` + `ResizeComposition` (always on) and persists via
`gabi:colagens` (`initColagensCompositions`).

**Debug mode** (`mode: 'debug'`, default): mounts Save / numeric inputs.
Home’s Debug button no longer turns this on — it only toggles the scroll HUD.

## Pattern

```astro
import CollageEditable from '@ui/CollageEditable/CollageEditable.astro';
import {
  COLLAGE_IMAGE_CONFIG,
  COLLAGE_HINT_CONFIG,
  collageConfig,
} from '@ui/CollageEditable/collage-editable-config';

<CollageEditable id="main" class="collage__main-img" config={COLLAGE_IMAGE_CONFIG}>
  <img src="…" alt="…" />
</CollageEditable>

<CollageEditable
  id="polaroid"
  class="collage__polaroid"
  config={collageConfig(COLLAGE_IMAGE_CONFIG, { rotationDefault: 5 })}
>
  <img src="/images/flores-poster.webp" alt="Flores" />
</CollageEditable>

<CollageEditable id="hint" class="collage__hint" config={COLLAGE_HINT_CONFIG}>
  <p class="home-nav-hint">…</p>
</CollageEditable>
```

O menu da Home não é item do `CollageEditable`: fica numa `HomeSection` id=`nav` (arraste só em Y), e o vão entre os itens vem da prop `itemGap` do `HomeNav` (`HOME_NAV_GAP_REM` em `lib/home-nav-gap.ts`, o vão do Figma, igual entre todos os itens, #709, #769). O preset `COLLAGE_NAV_CONFIG` (gap + tamanho) usa o mesmo gap padrão e hoje só aparece nos testes do editor.

Client: `initCollageEditable(stage, { mode: 'play' })` on Home.
Debug chrome (`ensureCollageControls`) mounts only in `mode: 'debug'`.

**Play mode** (`initCollageEditable(root, { mode: 'play' })`, used by the Home
sticker stage): drag to move, rotate handle / Shift+drag / wheel to rotate,
pointer down brings the piece to the front. No Save/inputs. Adds
`.collage-editable--interactive` (grab/grabbing cursors). Optional `persistKey`
writes the layout to localStorage on pointerup. `resetCollageEditable(root, persistKey)`
restores the CSS layout and clears the saved snapshot.

Home Debug button: scroll HUD + dump only (`gabi-debug`). It does **not**
mount collage Save/inputs.

## Config shape

| Key | Shape | Dump field |
| --- | --- | --- |
| `drag` | `boolean` | enables `x` / `y` via drag |
| `scale` | `{ min, max, step, default? }` | `scale` |
| `rotation` | `{ min, max, step, default? }` | `rotation` |
| `gap` | `{ min, max, step, default? }` | `gap` (rem) |
| `size` | `{ options, default? }` | `size` (DynamicTitle) |
| `textSize` | `{ options, default? }` | `textSize` |
| `fontWeight` | `{ options, default? }` | `fontWeight` |

Omit keys that do not apply. Dump always includes `id`, `x`, `y`, plus only
configured fields.

Presets: `COLLAGE_IMAGE_CONFIG`, `COLLAGE_HINT_CONFIG`, `COLLAGE_NAV_CONFIG`.
Helper: `collageConfig(base, { rotationDefault, … })`.
