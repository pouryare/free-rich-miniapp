# Loading speed — short design (2026-12-08)

## Intent and why

The Mini App already ships a shimmer splash, a split vendor chunk
(React + TipTap, ~651 kB raw / 206 kB gzip), a small app chunk
(~117 kB / 37 kB gzip), lazy Preview/ToolsSheet/Settings panels, and
minified JS/CSS served with edge compression negotiation on Cloudflare
(brotli where the client advertises it, gzip otherwise). This design
covers the remaining wins the user approved as "all of them"
(bundles A + B + C from the ranked list).

## Goals

1. Start downloading the critical JS immediately (preload hints).
2. Let repeat opens reuse caches safely (short-lived HTML, immutable
   hashed assets).
3. Make first paint look like the app (prerendered editor shell inside
   the splash).
4. Shrink the vendor chunk by removing provably unused TipTap
   extensions, guarded by serializer parity tests.
5. Make lazy panels feel instant (idle prefetch after first paint).

## Non-goals

- No service worker (needs a stricter update story first).
- No HTTP/2 push or 103 Early Hints (marginal beyond preload; static
  assets path does not use them).
- No precompressed .br/.gz siblings: Cloudflare negotiates compression
  at the edge for Workers Static Assets, so build-time siblings buy
  little and complicate deploys. tgcloud compression remains unverified
  until waitlist access allows measuring it.
- No webfont work (system stack only, already optimal).

## Approaches considered

- **A. Preload + cache only.** Smallest, safest. Rejected as the whole
  answer because the user chose all bundles.
- **B. A + prerendered shell.** Adds perceived speed. Included.
- **C. B + extension audit + idle prefetch.** Largest win, slightly
  more risk in the audit step. **Chosen** (user: "i want all of them").

## Design (chosen: C, all of it)

### 1. Modulepreload hints

- `vite.config.js`: after bundle generation, inject
  `<link rel="modulepreload">` for the vendor chunk and the entry app
  chunk into the built `index.html`, so both fetches start during HTML
  parse instead of after the module graph is discovered.
- Implementation shape: a small build plugin using `generateBundle`
  to collect the emitted chunk file names, then `transformIndexHtml`
  (post order) to insert the hints. Fallback if plugin ordering proves
  awkward in Vite 6: a `scripts/inject-preload.mjs` step wired into the
  `build` npm script that rewrites `dist/index.html` by matching the
  emitted asset names. Builder picks whichever the build proves simpler;
  either is build-time only, no runtime cost.

### 2. Cache fix for index.html

- `web/index.html`: remove the `no-cache, no-store` meta tags left over
  from the auth-debugging era; they force re-download of the shell on
  every open and fight repeat-visit speed.
- `web/public/_headers` (copied to `dist/_headers`, understood by
  Workers Static Assets): `/assets/*` gets
  `Cache-Control: public, max-age=31536000, immutable` (hashed names);
  `/index.html` and `/` get a short lifetime with revalidation
  (`public, max-age=300, must-revalidate`) so a stale shell cannot point
  at deleted hashed chunks after a redeploy.
- Keep the existing wrangler assets config otherwise unchanged; if the
  `_headers` file conflicts with the known `assets.headers` wrangler
  warning, drop the wrangler-side attempt and rely on `_headers` only.

### 3. Prerendered editor shell inside the splash

- Extend the inline splash in `web/index.html` from abstract shimmer
  bars to a skeleton that mirrors the app layout: top bar with icon
  circles, toolbar pill row, a few editor text lines, bottom bar with
  mode pill and round send button. Pure inline CSS, `aria-hidden`,
  `pointer-events: none`, removed by the existing mount effect in
  `web/src/App.jsx` (the `splash-done` fade). No new requests, no JS.

### 4. TipTap extension audit

- Inventory every extension imported in
  `web/src/components/useTfrEditor.js` and grep for actual command/UI
  usage across `web/src` (serializer, editor-actions, extensions).
- Remove only extensions with zero usage (candidates to verify, not
  assumed: `TextAlign` if no alignment command exists, `Color` if no
  color command exists). `TextStyle` stays if `Color` goes only when
  nothing else needs it — check first.
- Guard: full Vitest suite (serializer + consistency parity tests) and
  production build must stay green; report vendor size before/after.
  If nothing is provably unused, ship the audit result as "keep all"
  with the evidence, no removal.

### 5. Idle prefetch of lazy panels

- In `web/src/App.jsx`, after mount, schedule `requestIdleCallback`
  (fallback: `setTimeout` ~2000 ms) to dynamically import the same
  lazy chunks used by `React.lazy` for Preview, ToolsSheet, Settings.
- Skip prefetch when `navigator.connection.saveData` is true or
  `effectiveType` is `2g`/`slow-2g`, to respect metered connections.

## Invariants

- Hashed `/assets/*` chunks are immutable; `index.html` revalidates
  quickly so it never points at chunks a new deploy deleted.
- Splash removal still happens on mount; if JS fails entirely, the
  splash remains visible (honest failure, not a blank page).
- Extension removal cannot change serializer output: parity tests are
  the gate, not eyeballing.
- Prefetch is best-effort only; failures are swallowed silently.

## Verification

- `npm test` green (parity suite guards the audit).
- `npm run verify` and `npm run test:cf` green.
- Build output compared: vendor chunk size before/after; preload links
  present in `dist/index.html`; `_headers` present in `dist/`.
- Live Cloudflare check: `Content-Encoding` negotiated (br/gzip),
  cache headers on `/` vs `/assets/*`, splash markup present, homepage
  200 with the new bundle.
- Manual beta: cold open shows shell skeleton then fades; second open
  is noticeably faster; Preview/Tools/Settings open without visible
  lazy-load delay.

## Left to the builder

- Exact preload injection mechanism (plugin vs post-build script),
  whichever the Vite 6 build proves simpler.
- Whether any extension is actually removable (evidence-driven).
- Whether `_headers` or wrangler config carries the cache rules,
  based on what the deployed headers show.
