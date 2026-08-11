# CollageEditable

Astro-idiomatic “HOC”: a **wrapper component + default slot** plus a shared
client TS module. There is no React HOC — capabilities come from a JSON
`CollageEditorConfig` on each instance.

## Pattern

```astro
import CollageEditable from '../CollageEditable/CollageEditable.astro';
import {
  COLLAGE_IMAGE_CONFIG,
  COLLAGE_HINT_CONFIG,
  COLLAGE_NAV_CONFIG,
  collageConfig,
} from '../CollageEditable/collage-editable-config';

<CollageEditable id="main" class="collage__main-img" config={COLLAGE_IMAGE_CONFIG}>
  <img src="…" alt="…" />
</CollageEditable>

<CollageEditable
  id="polaroid"
  class="collage__polaroid"
  config={collageConfig(COLLAGE_IMAGE_CONFIG, { rotationDefault: 5 })}
>
  <img src="/images/flores.gif" alt="Flores" />
</CollageEditable>

<CollageEditable id="hint" class="collage__hint" config={COLLAGE_HINT_CONFIG}>
  <HomeNavHint />
</CollageEditable>

<CollageEditable
  id="nav"
  class="collage__nav-editor"
  config={collageConfig(COLLAGE_NAV_CONFIG, { gapDefault: 1.5, sizeDefault: 'xl' })}
>
  <nav class="collage__nav">…</nav>
</CollageEditable>
```

Client init (Home script): `initCollageEditable` / `readAllCollageItemParams` from `collage-editable.ts`.

Debug gate: build default `PUBLIC_DEBUG`; runtime toggle persists in
`localStorage` key `gabi-debug`. Home adds `.collage-editable--debug` and
calls `initCollageEditable()`.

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
