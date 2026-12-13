# Vendored files

Third-party code and fonts copied into the project so the site works offline
and needs no build step. To update one: `npm install <package>` in any scratch
folder, copy the file named below over the old one, update this table.

| File | Package | Version | Licence | Copied from |
| --- | --- | --- | --- | --- |
| `vendor/htm-preact-standalone.js` | htm (bundles Preact + hooks) | 3.1.1 | Apache-2.0 (htm), MIT (Preact) | `node_modules/htm/preact/standalone.module.js` |
| `vendor/highs/highs.mjs`, `vendor/highs/highs.wasm` | highs (HiGHS LP/MIP solver, WebAssembly) | 1.15.4 | MIT | `node_modules/highs/build/` |
| `assets/fonts/big-shoulders-latin-wght-normal.woff2` | @fontsource-variable/big-shoulders | 5.3.0 | SIL OFL 1.1 | `files/` in the package |
| `assets/fonts/hanken-grotesk-latin-wght-normal.woff2` | @fontsource-variable/hanken-grotesk | 5.3.0 | SIL OFL 1.1 | `files/` in the package |

Planned: a chart library and possibly GSAP in M3/M4 (hand-drawn SVG preferred).
Import vendored JavaScript only through a wrapper in `site/js/lib/` (see `lib/preact.js`).
