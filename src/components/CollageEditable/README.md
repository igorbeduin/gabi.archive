# CollageEditable

Astro-idiomatic “HOC”: a **wrapper component + default slot** plus a shared
client TS module. There is no React HOC — capabilities come from a JSON
`CollageEditorConfig` on each instance.

## Render bypass (performance)

With **debug off**, the Astro component is a **thin passthrough**:

- Layout wrapper keeps `collage-editable` + positioning classes (`collage__*`)
- Slot content + optional transform defaults (inline style on `__visual`)
- `data-collage-config` JSON for lazy upgrade
- **No** editor chrome (inputs / selects / Save) in the SSR HTML
- **No** `initCollageEditable` until debug turns on

Home **dynamic-imports** `collage-editable.ts` only when debug is active, so the
editor module stays off the critical path in normal browsing.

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

Client (Home script, debug on only): dynamic `import('../CollageEditable/collage-editable')`
then `initCollageEditable` / `readAllCollageItemParams`. Controls are mounted
from `data-collage-config` via `ensureCollageControls` on first init; tear-down
removes listeners and chrome when debug turns off.

**Play mode** (`initCollageEditable(root, { mode: 'play', persistKey })`, used
by `/colagens`): drag to move, rotate handle / Shift+drag / wheel to rotate,
pointer down brings the piece to the front. No Save/inputs. Adds
`.collage-editable--interactive` (grab/grabbing cursors). With `persistKey`
(e.g. `gabi:colagens`), positions, rotations, and stack order are restored from
`localStorage` on init and saved on pointerup (wheel is debounced).
`resetCollageEditable(root, persistKey)` restores the CSS layout and clears
the saved snapshot.

Debug gate: build default `PUBLIC_DEBUG`; runtime toggle persists in
`localStorage` key `gabi-debug`. Home adds `.collage-editable--debug` and
lazy-inits the editor. Runtime toggle works **without** rebuild.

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
