# Lighthouse baseline

Generated: 2026-08-04T03:16:12.164Z

URL base: `http://localhost:4321` (desktop form factor).

Targets from M5-02: Performance ≥ 90, LCP < 2.5s, CLS < 0.1, INP < 200ms.

| Route | Perf | a11y | BP | SEO | LCP | CLS | INP |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/` | 67 | 100 | 100 | 100 | 32.0 s | 0.005 | — |
| `/about` | 86 | 100 | 100 | 100 | 1.9 s | 0 | — |
| `/branding` | 85 | 100 | 100 | 100 | 2.0 s | 0 | — |
| `/showcase/leticia-piercer` | 84 | 100 | 100 | 100 | 2.1 s | 0 | — |

Raw JSON: `docs/performance/lighthouse-baseline.json`.

Re-run: `npm run build && npm run audit:lighthouse`.

### Notes (04/08/2026)

- Home Performance **67** / LCP **~32 s** is dominated by large collage GIF(s); CLS is fine (0.005). Closing the M5-02 numeric targets on Home depends on media strategy (hub **7.7**), not on missing measurement.
- About / Branding / Showcase sit in the mid-80s for Performance with **a11y 100** and CLS ≈ 0 — below the ≥ 90 Performance goal but measured reproducibly.
- axe-core (serious/critical) runs in Playwright via `tests/e2e/a11y.spec.ts` on the main routes.
