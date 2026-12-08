# Wave 5 UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the mobile instant-close bug, make Send an explicit dropdown, expand the selection popover, move phone panels to bottom sheets, and add a context-aware floating dock — phased 0→3, each phase independently shippable.

**Architecture:** Client-only. All new surfaces reuse the existing action registry (`allActions()` in `web/src/editor/editor-actions.js`: marks, block styles, lists, media, table, block ops with `isActive`/`enabled` predicates) and the existing `Popover`/`BubbleMenu`/sheet patterns. A pure dismiss-guard helper makes the touch fix unit-testable; a context-detection module maps editor state to dock state.

**Tech Stack:** React 19, TipTap/ProseMirror, Vite 6, Vitest/jsdom, playwright-core (cached Chromium) for touch repros, Cloudflare Workers deploy.

**Spec:** `docs/superpowers/specs/2026-12-08-wave5-ux-design.md`

## Global Constraints

- No backend, endpoint, or data-model changes; client-only wave.
- No new npm dependencies.
- Every popover/sheet button that runs an editor action must use `onMouseDown={(e) => e.preventDefault()}` (selection-preservation pattern from `SelectionBubble.jsx`) and actions re-focus via `chain().focus()`.
- New i18n keys go in both `web/src/i18n/en.json` and `web/src/i18n/fa.json`.
- Per phase: `npm test` + `npm run verify` + `npm run test:cf` + `npm run build` green, touch/browser spot-check, commit, `npm run deploy:cf`.
- Touch repros run at a mobile viewport (390×844, touch) via playwright-core against `vite preview` of the production build.
- A surface must never close on the tap/gesture that opened it (the regression class this wave exists to kill).

## Review Focus

1. Tap a toolbar menu button on mobile → its popover stays open (opening-tap guard). Owned by Task 0.2 test.
2. Keyboard opens while a sheet is up → sheet resizes/repositions via `visualViewport`, never closes; inputs stay reachable. Owned by Task 2.1 browser check.
3. Caret/selection inside a table cell → dock shows table actions and they run; formatting stays blocked. Owned by Tasks 1.1 + 3.1 tests.
4. Running a dock/popover action must not collapse the selection; typing continues in place. Owned by Task 3.3 browser check.
5. Long-press Send opens the mode menu without sending on release; a quick tap still sends exactly once. Owned by Task 1.2 browser check.

## File Structure

- Create: `web/src/lib/dismiss.js` — pure outside-tap + open-guard helpers (unit-testable).
- Create: `web/src/editor/context.js` — `detectContext(editor)` → dock state.
- Create: `web/src/components/Sheet.jsx` — shared overlay/sheet shell (centered modal ≥640px, bottom sheet below).
- Create: `web/src/components/CsvWizard.jsx` — wizard extracted from ToolsSheet (own sheet or embedded).
- Create: `web/src/components/ContextDock.jsx` — floating button + context popover + block gutter handle.
- Modify: `web/src/components/Popover.jsx` — pointer-based dismiss, open guard, visualViewport reposition.
- Modify: `web/src/components/ToolsSheet.jsx`, `Settings.jsx`, `Dialog.jsx` — guard backdrop dismiss; adopt `Sheet` in Phase 2; wizard section replaced by launcher in Phase 1.
- Modify: `web/src/components/BottomBar.jsx` — split Send (chevron mode segment, long-press, Schedule entry).
- Modify: `web/src/components/SelectionBubble.jsx` — full mark set with active states, link actions, "More" block conversions.
- Modify: `web/src/components/TableBubble.jsx` — render from `TABLE_ACTIONS` after lift (Phase 3).
- Modify: `web/src/editor/editor-actions.js` — `allowInTableCell` support in `isActionEnabled`; table-math actions lifted into `TABLE_ACTIONS` (Phase 3).
- Modify: `web/src/App.jsx` — wizard-open state, dock suppression wiring, a11y `dockEnabled` pref.
- Modify: `web/src/styles/app.css`, `web/src/styles/menu.css` — sheet/dock/menu styles, coarse-pointer targets.
- Modify: `web/src/i18n/en.json`, `web/src/i18n/fa.json` — new keys.
- Test: `tests/wave5-dismiss.test.js`, `tests/wave5-context.test.js`, `tests/wave5-tablecell.test.js`; scripts: `/tmp/wave5-touch.mjs` (throwaway repro, per phase).

---

### Task 0.1: Touch repro of the instant-close bug

**Files:**
- Create (throwaway): `/tmp/wave5-touch.mjs`

**Interfaces:**
- Consumes: production build served by `vite preview` on port 4173.
- Produces: pass/fail evidence for the four surfaces (Tools sheet, toolbar popover, send menu, wizard) under touch tap.

- [ ] **Step 1: Write the repro**
Playwright-core (require from `/home/pourya/Desktop/routeflow/node_modules/playwright-core`, executable from `~/.cache/ms-playwright/chromium-*/chrome-linux64/chrome`), mobile context (390×844, `hasTouch: true`). For each surface: dispatch tap, wait 600ms, assert still visible:
  1. Header Tools icon → `.sheet` visible.
  2. Toolbar "Aa" (formatting) button → `.popover` visible.
  3. Wand button → palette popover visible.
  4. BottomBar mode pill → send menu visible.
Print one PASS/FAIL line per surface. Run via `nohup node /tmp/wave5-touch.mjs > /tmp/wave5-touch.log 2>&1 &` (buffered-pipe lesson from CSV hunts).

- [ ] **Step 2: Run against current build**
Run: `npm run build && (npx vite preview --port 4173 &) && node /tmp/wave5-touch.mjs`
Expected: at least one FAIL confirming the instant-close on touch surfaces. Record which surfaces fail — this is the Phase 0 evidence baseline.

### Task 0.2: Dismiss hardening — Popover + sheet backdrops

**Files:**
- Create: `web/src/lib/dismiss.js`
- Modify: `web/src/components/Popover.jsx:59-85`
- Modify: `web/src/components/ToolsSheet.jsx:294`, `web/src/components/Settings.jsx:44`, `web/src/components/Dialog.jsx:162-166`
- Test: `tests/wave5-dismiss.test.js`

**Interfaces:**
- Produces: `export function isOutsideTap(target, panelEl, anchorEl): boolean` and `export function withinOpenGuard(openedAt, now, guardMs = 350): boolean` in `web/src/lib/dismiss.js`.
- Popover keeps its props (`open`, `anchorEl`, `onClose`, `align`, `placement`, `className`, `children`) unchanged.

- [ ] **Step 1: Write failing tests**
Pure-helper tests: inside panel → false; on anchor → false; outside both → true; null panel → true; `withinOpenGuard(t, t+100)` → true; `withinOpenGuard(t, t+1000)` → false.

- [ ] **Step 2: Run test to verify it fails**
Run: `npm test -- tests/wave5-dismiss.test.js`
Expected: FAIL (module not found).

- [ ] **Step 3: Implement `dismiss.js`**
Minimal pure functions per the signatures above.

- [ ] **Step 4: Harden `Popover.jsx`**
  - Record `openedAtRef` when `open` becomes true.
  - Replace the `mousedown`/`resize` listeners: `pointerdown` (capture) → close only if `isOutsideTap(...) && !withinOpenGuard(openedAtRef.current, Date.now())`.
  - Replace close-on-resize with reposition: listen to window `resize` + `visualViewport.resize` and re-run the existing layout effect computation (extract it into a `recompute()` callback used by both).
  - Escape handling unchanged.

- [ ] **Step 5: Guard sheet/dialog backdrops**
In ToolsSheet, Settings, Dialog overlays: add a mount-time ref (`openedAtRef` set on mount) and switch `onMouseDown` → `onPointerDown`, closing only when `event.target === event.currentTarget && !withinOpenGuard(openedAtRef.current, Date.now())`.

- [ ] **Step 6: Run tests + repro**
Run: `npm test -- tests/wave5-dismiss.test.js` then the Task 0.1 script.
Expected: unit tests PASS; all four touch surfaces PASS.

- [ ] **Step 7: Verify + commit + deploy**
Run: `npm test && npm run verify && npm run test:cf && npm run build`
Commit: `Wave 5 Phase 0: pointer-based dismiss with open guard, visualViewport reposition (fixes mobile instant-close)`. Deploy: `npm run deploy:cf`.

### Task 1.1: Table-cell action allowance

**Files:**
- Modify: `web/src/editor/editor-actions.js:789-795` (`isActionEnabled`), `TABLE_ACTIONS` entries (`:264-320`)
- Test: `tests/wave5-tablecell.test.js`

**Interfaces:**
- Produces: actions may carry `allowInTableCell: true`; `isActionEnabled` honors it (still respects `action.enabled`).

- [ ] **Step 1: Write failing test**
Real TipTap editor (existing test harness pattern from `tests/waves.test.js`): place caret in a table cell; assert `isActionEnabled(TABLE_ACTIONS.find(a => a.id === 'addRow'), editor)` is true and a formatting action (bold) is false.

- [ ] **Step 2: Run to verify failure**

- [ ] **Step 3: Implement**
In `isActionEnabled`: `if (isInTableCell(editor) && !action.allowInTableCell) return false;` before the `enabled` check. Add `allowInTableCell: true` to every entry in `TABLE_ACTIONS`.

- [ ] **Step 4: Run tests (pass), full suites, commit, deploy**
Commit: `Wave 5 Phase 1a: allow table actions inside table cells (allowInTableCell)`.

### Task 1.2: Split Send control

**Files:**
- Modify: `web/src/components/BottomBar.jsx:22-26,95-98,138-193`
- Modify: `web/src/i18n/en.json`, `web/src/i18n/fa.json` — keys `send.scheduleAction`, `send.chooseMode` (aria)
- Modify: `web/src/App.jsx` — pass `onOpenSchedule={() => setToolsOpen(true)}` (scroll target deferred; Tools scheduling section is the destination for now)

**Interfaces:**
- BottomBar gains optional prop `onOpenSchedule?: () => void`. Existing props unchanged.

- [ ] **Step 1: Mode segment becomes an explicit dropdown**
The `.bb-mode-btn` pill shows a per-mode icon (rich → `SendIcon`, draft → `SaveIcon`/cloud, edit → pencil — reuse existing `Icons.jsx` exports; add `ChevronDownIcon` if absent) plus current-mode label plus chevron; add `aria-haspopup="menu"` and `aria-expanded={sendMenuOpen}`. Click still opens the existing send-menu Popover.

- [ ] **Step 2: Long-press on the round send button**
Pointer timer: on `pointerdown` start 500ms timer → open menu + set ref `longPressedRef = true`; on `pointerup`/`pointerleave` clear timer; `onClick` sends only when `!longPressedRef.current` (reset ref after). Quick tap behavior unchanged (sends current mode once — Review Focus #5). Keep existing `onContextMenu` handler.

- [ ] **Step 3: Schedule entry in the menu**
Add a divider and a `send.scheduleAction` item (hidden when `onOpenSchedule` is absent) that closes the menu and calls `onOpenSchedule`.

- [ ] **Step 4: Verify + commit + deploy**
Full suites + build; touch script extended: quick tap on send (mock refuses gracefully), long-press opens menu, mode pill opens menu. Commit: `Wave 5 Phase 1b: split Send — chevron mode dropdown, long-press menu, Schedule entry`.

### Task 1.3: Expanded selection popover

**Files:**
- Modify: `web/src/components/SelectionBubble.jsx` (rewrite body; keep BubbleMenu, pluginKey `selectionBubble`, table-cell suppression)
- Modify: `web/src/i18n/en.json`, `web/src/i18n/fa.json` — key `bubble.more` if absent

**Interfaces:**
- Consumes: `FORMAT_ACTIONS`, `TEXT_STYLE_ACTIONS`, `EXTRA_ACTIONS` (code/clearFormat), `LINK_ACTION`, `isActionActive` from `editor-actions.js`.
- Optional prop `suppress?: boolean` — when true, `shouldShow` returns false (used by Phase 3 dock).

- [ ] **Step 1: Mark row**
Render one chip per `FORMAT_ACTIONS` entry + code + clearFormat: icon from `action.icon`, `active` class from `isActionActive(action, editor)`, `onMouseDown` preventDefault, click runs `action.run(editor, ctx)` with the existing notify-on-error wrapper.

- [ ] **Step 2: Link + More**
Link chip runs `insertLink` (existing). "More" toggles a second row with `TEXT_STYLE_ACTIONS` conversions (paragraph/quote/pullquote/codeBlock/footer; heading parent expands `children` as H1–H6 chips) filtered by `isActionEnabled`.

- [ ] **Step 3: Narrow-screen layout**
CSS: `.selection-bubble` allows horizontal scroll (`overflow-x: auto; max-width: calc(100vw - 16px)`) — extend the existing wave rule; two-row wrap acceptable alternative.

- [ ] **Step 4: Verify + commit + deploy**
Suites + build + browser: select text → bubble shows all marks with correct active states; toggle works and selection survives. Commit: `Wave 5 Phase 1c: full selection popover — all marks with active states, link, block conversions`.

### Task 1.4: CSV wizard as its own sheet + launcher

**Files:**
- Create: `web/src/components/CsvWizard.jsx` — owns file input, wizard state, preview, insert/cancel; props: `{ open, editor, onClose, onToast }`
- Modify: `web/src/components/ToolsSheet.jsx` — remove wizard state/handlers/preview JSX (`:106-154,336-385`); file row gains a "CSV table" launcher button calling new prop `onOpenCsvWizard`
- Modify: `web/src/App.jsx` — `csvOpen` state; render `<CsvWizard open={csvOpen} editor={editor} onClose={() => setCsvOpen(false)} onToast={(m, ty) => toast(m, ty)} />` inside a `Suspense` (lazy like ToolsSheet, or static import if chunk pressure is fine — builder's call, keep first-use latency low)
- Modify: `web/src/styles/app.css` — sticky footer for wizard (`.tools-wizard-actions { position: sticky; bottom: 0; }`)

**Interfaces:**
- Consumes: `csvToWizardHtml`, `detectHeaderRow`, `parseCsvWithDelimiter` from `web/src/editor/csv-table.js`; localStorage key `tfr-csv-wizard-prefs` → `{ delimiter, normalizeDigits, dropEmptyColumns }`.
- Produces: `CsvWizard({ open, editor, onClose, onToast })`; ToolsSheet prop `onOpenCsvWizard?: () => void`.

- [ ] **Step 1: Extract the wizard**
Move state + `wizardPreview`/`insertFromWizard`/`importFile('csv')` logic from ToolsSheet into CsvWizard with its own hidden file input and backdrop. Insert on success: `editor.chain().focus().insertContent(out.html).run()`, toast `tools.csvImported`, close (existing behavior).
- [ ] **Step 2: Remember options**
Load/save `tfr-csv-wizard-prefs` (delimiter stored only when non-auto; headerRow always auto-detected per file). Pre-fill controls from prefs on open.
- [ ] **Step 3: Tools launcher**
File row button `{t('tools.importCsv')}` (existing key) → closes Tools, calls `onOpenCsvWizard`. Remove the embedded wizard JSX from ToolsSheet; keep HTML import in place.
- [ ] **Step 4: Sticky actions**
Insert/Cancel in a sticky footer inside the wizard sheet body (CSS above).
- [ ] **Step 5: Verify + commit + deploy**
Suites + build; browser: open wizard directly, pick the commission CSV, preview shows title paragraph + table, Insert lands in editor and sheet closes. Commit: `Wave 5 Phase 1d: CSV wizard extracted to its own sheet with remembered options and sticky actions`.

### Task 2.1: Shared Sheet shell + mobile bottom sheets

**Files:**
- Create: `web/src/components/Sheet.jsx` — props `{ open, onClose, title, children, className }`; renders `null` when closed; owns overlay, backdrop dismiss (guarded, Phase 0 rules), Escape, drag handle.
- Modify: `web/src/components/ToolsSheet.jsx`, `Settings.jsx`, `CsvWizard.jsx` — replace local `.overlay`/`.sheet` shells with `Sheet` (keep inner content/classes).
- Modify: `web/src/components/Dialog.jsx` — adopt `Sheet` only if it fits without breaking dialog kinds; otherwise keep shell, already guarded.
- Modify: `web/src/styles/app.css` — `@media (max-width: 640px)`: `.sheet` becomes bottom sheet (full-width, `border-radius: 16px 16px 0 0`, `align-items: flex-end`), `.sheet-handle` visible; desktop unchanged.

**Interfaces:**
- Produces: `Sheet({ open, onClose, title, children, className })`.
- Consumers keep their props; only shell internals change.

- [ ] **Step 1: Implement Sheet.jsx**
Overlay div (`onPointerDown` backdrop dismiss with `withinOpenGuard` + `event.target === event.currentTarget`), panel with `role="dialog"`, `aria-modal`, header row (title + close button), drag handle div (visual only until Step 2). Escape key closes (capture, stopPropagation — same as Dialog provider pattern).
- [ ] **Step 2: Swipe-down close (handle/header only)**
Pointer handlers on handle+header: track dy; translateY follows finger up to 40% height; on release, if dy > 120px or velocity high → close, else snap back. Body scroll untouched (spec risk mitigation). Respect `body.a11y-reduced-motion` (no transform animation).
- [ ] **Step 3: Keyboard-aware height**
Panel `max-height` uses `100dvh` and a `visualViewport` resize listener sets `--sheet-vh` on the panel; inputs remain reachable when the software keyboard opens (Review Focus #2).
- [ ] **Step 4: Migrate shells**
ToolsSheet/Settings/CsvWizard use Sheet; Dialog migrates only if its kind-specific footer/buttons survive unchanged in tests.
- [ ] **Step 5: Verify + commit + deploy**
Suites + build; mobile browser: Tools opens as bottom sheet, swipe-down on handle closes, scroll inside works, keyboard resize keeps first input visible; desktop ≥640px still centered modal, pixel-identical content. Commit: `Wave 5 Phase 2: shared Sheet shell, mobile bottom sheets with swipe-down and keyboard-aware height`.

### Task 2.2: Send menu as sheet on mobile + presets row

**Files:**
- Modify: `web/src/components/BottomBar.jsx` — send menu content gains a presets section (from `listPresets(createPresetStore())`, apply via new prop `onApplyPreset`); on phone width the Popover content is styled as a sheet (reuse `.sheet` classes when viewport ≤640px — simplest: wrap menu in Sheet when `window.innerWidth <= 640` at open time).
- Modify: `web/src/App.jsx` — pass `onApplyPreset` (existing App handler used by ToolsSheet: copies chatId/bcc/mode/RTL).

**Interfaces:**
- BottomBar gains `onApplyPreset?: (preset) => void` (same shape as ToolsSheet's prop).

- [ ] **Step 1: Presets section**
Below the three modes + Schedule entry: list presets (name + chat suffix), click applies preset, closes menu, toasts `toast.settingsSaved` (existing key). Empty list → section hidden.
- [ ] **Step 2: Mobile sheet treatment**
When opened at ≤640px, render menu inside `Sheet` (title `send.menuTitle`) instead of Popover; desktop keeps Popover anchored to sendRef.
- [ ] **Step 3: Verify + commit + deploy**
Suites + build; mobile: mode pill → bottom sheet with modes, Schedule, presets; applying a preset updates Settings values. Commit: `Wave 5 Phase 2b: send menu sheet on mobile with destination presets`.

### Task 3.1: Context detection module

**Files:**
- Create: `web/src/editor/context.js`
- Test: `tests/wave5-context.test.js`

**Interfaces:**
- Produces: `export function detectContext(editor): 'empty' | 'selection' | 'table' | 'media' | 'link' | 'block'`.
  - `empty`: doc text length 0.
  - `table`: `editor.isActive('table')` (caret in cell) — checked before selection so table-cell selections report table.
  - `media`: caret/selection on image/mediaBlock/galleryBlock/mapBlock (`isActive` checks).
  - `link`: `editor.isActive('link')` and selection empty or within link.
  - `selection`: `from !== to`, not in table.
  - `block`: otherwise (caret in a normal block).
- Null editor → `'empty'`.

- [ ] **Step 1: Write failing tests**
Real editor harness (pattern from `tests/table-paste.test.js`): empty doc; paragraph caret; selected text; caret in table cell; caret on inserted image; caret in link text. Assert state per case.
- [ ] **Step 2: Run to verify failure.**
- [ ] **Step 3: Implement `detectContext` per the precedence above (try/catch → 'block').**
- [ ] **Step 4: Run tests (pass) + full suites. Commit only with Task 3.2 (module unused until wired).**

### Task 3.2: Context dock (floating button + popover + suppression)

**Files:**
- Create: `web/src/components/ContextDock.jsx` — props `{ editor, ctx, onOpenCsvWizard, disabled }`.
- Modify: `web/src/editor/editor-actions.js` — lift table math into registry: add `TABLE_MATH_ACTIONS` (Σ total, sort asc, sort desc, dedupe) implemented over the same helpers TableBubble uses (`sumColumnValues`, `formatTableNumber`, `sortRowsByColumn`, `dedupeRows` from `table-math.js`/`table-rows.js`), each `allowInTableCell: true`; Σ keeps the <0.8 coverage guard (notify `table.lowCoverage` instead of `window.alert`).
- Modify: `web/src/components/TableBubble.jsx` — keep as-is this phase (parity verified in 3.3, removal in 3.4 optional).
- Modify: `web/src/App.jsx` — render `<ContextDock>` unless focusMode or a11y `dockEnabled === false`; pass `suppress` to SelectionBubble whenever dock state is `selection` OR `table` (dock owns those states).
- Modify: `web/src/components/SelectionBubble.jsx` — honor `suppress` prop from Task 1.3.
- Modify: `web/src/styles/app.css` — `.context-dock` (fixed, inset-inline-end 12px, above bottombar via `bottom: calc(76px + env(safe-area-inset-bottom))`), `.context-dock-btn` 48px circle, popover panel styling; hidden in focus mode (App doesn't render it).
- Modify: `web/src/i18n/en.json`, `web/src/i18n/fa.json` — keys `dock.label`, `dock.empty`, `dock.selection`, `dock.block`, `dock.table`, `dock.media`, `dock.link`, `dock.pinned`, `dock.hide` (aria), `table.colTotal` if needed.

**Interfaces:**
- Consumes: `detectContext` (Task 3.1), `allActions()`, `TABLE_ACTIONS`, `TABLE_MATH_ACTIONS`, `isActionEnabled/isActionActive`, presets not needed here.
- Produces: `ContextDock({ editor, ctx, onOpenCsvWizard, disabled })` internally tracking editor selection/transaction events to recompute state (subscribe via `editor.on('selectionUpdate' | 'transaction')`, cleanup on unmount).

- [ ] **Step 1: State + icon mapping**
Wand icon for `empty`, TextStyleIcon for `selection`, ParagraphIcon for `block`, TableIcon for `table`, ImageIcon for `media`, LinkIcon for `link` (existing Icons.jsx exports; add `ChevronDownIcon` here if Task 1.2 didn't).
- [ ] **Step 2: Popover content per state**
  - empty: insert actions (MEDIA_ACTIONS inserts, insertTable, FORMULA_ACTION, LINK_ACTION), CSV wizard launcher (`onOpenCsvWizard`), snapshot-now (via ctx? — if no ctx hook, omit; builder checks App ctx surface and wires only if trivial).
  - selection: FORMAT_ACTIONS + code + clear + link (same chips as SelectionBubble — extract shared chip renderer if duplication appears; preferred: reuse by importing a small `MarkChips` from SelectionBubble refactor in this task).
  - block: TEXT_STYLE_ACTIONS (heading children flattened), LIST_ACTIONS, duplicate/move/delete from EXTRA_ACTIONS subset.
  - table: TABLE_ACTIONS + TABLE_MATH_ACTIONS (all `allowInTableCell`).
  - media: caption action (MEDIA_ACTIONS caption entry) + block ops (duplicate/delete).
  - link: open (window.open href, noopener), copy (clipboard), edit (insertLink), remove link (unsetLink via chain).
  All buttons: `onMouseDown` preventDefault; run via shared wrapper (notify on reject); close popover after run except toggle marks (stay open while in selection state).
- [ ] **Step 3: Lift table math into registry (Step above) and unit-test**
Add tests to `tests/wave5-context.test.js` or new `tests/wave5-tablemath.test.js`: Σ appends total row in a real editor; low coverage refuses with notify key captured via fake ctx.
- [ ] **Step 4: Suppression wiring**
App computes dock visibility; `SelectionBubble suppress={dockState === 'selection' || dockState === 'table'}`. TableBubble keeps rendering in this task (both may show in table state — dock popover only appears on tap, so overlap = bubble + button; acceptable, resolved in 3.4 decision).
- [ ] **Step 5: Verify + commit + deploy**
Suites + build; browser matrix over the six states (empty doc, select text, caret, table caret, image caret, link caret) — right actions, selection survives runs. Commit: `Wave 5 Phase 3a: context dock — state-aware floating button and popover over the shared action registry`.

### Task 3.3: Pinned actions, gutter handle, hints, disable setting, toolbar collapse

**Files:**
- Modify: `web/src/components/ContextDock.jsx` — pinned row (localStorage `tfr-dock-pinned`, array of action ids, max 6; long-press a chip = pin/unpin? simpler: pin toggle button in popover header section listing current-context actions with pin icons — builder picks the simpler interaction that fits existing patterns).
- Modify: `web/src/App.jsx` — pass `a11y.dockEnabled` (default true) into ContextDock `disabled`; add the toggle in ToolsSheet accessibility section; gutter handle; toolbar collapse.
- Modify: `web/src/components/ToolsSheet.jsx` — a11y section gains `dock` toggle (key `tfr-a11y.dockEnabled`, persisted via existing savePrefs).
- Modify: `web/src/i18n/en.json`, `web/src/i18n/fa.json` — keys `a11y.dock`, `dock.pin`, `dock.hint.selection`, `dock.hint.table`, `dock.hint.empty` (one-time hints).
- Modify: `web/src/styles/app.css` — `.block-gutter-handle`, coarse-pointer 44px targets (extend existing a11y rule: `@media (pointer: coarse) { .sb-btn, .tb-btn, .dock-chip { min-width: 40px; min-height: 40px; } }`).

**Interfaces:**
- a11y prefs gain optional `dockEnabled?: boolean` (undefined = enabled).

- [ ] **Step 1: Pinned row**
Popover top row renders pinned actions applicable now; frequency not tracked (manual pin only — YAGNI vs spec "pinned/frequent"). Persist ids in `tfr-dock-pinned`.
- [ ] **Step 2: Block gutter handle**
Small handle at inline-start of the active block (position from `editor.view.coordsAtPos(from)` on selectionUpdate; hide when state is selection/table or doc empty). Tap opens the same dock popover anchored to the handle in `block` state.
- [ ] **Step 3: One-time hints**
Keys `tfr-hint-dock-selection|table|empty`; first time each state occurs, show a one-line hint above the dock button with dismiss; set localStorage flag.
- [ ] **Step 4: Disable setting + toolbar collapse**
ToolsSheet a11y toggle `a11y.dock`; when selection popover/dock popover is open, add class to workspace hiding `.tfr-toolbar` (CSS transition none under reduced-motion).
- [ ] **Step 5: Verify + commit + deploy**
Suites + build; browser: pin CSV action appears first in empty state; gutter tap opens block actions; disabling dock hides button; selection survives actions (Review Focus #4). Commit: `Wave 5 Phase 3b: dock pins, block gutter handle, one-time hints, disable setting, toolbar collapse`.

### Task 3.4: Fold table bubble into dock (parity gate)

**Files:**
- Modify: `web/src/components/TableBubble.jsx` — delete file if parity holds; remove import/render in `web/src/App.jsx`.
- Modify: `web/src/styles/app.css` — remove now-unused `.table-bubble` rules only if no other consumer.

- [ ] **Step 1: Parity check**
Touch script: caret in table → dock button visible with table icon; tap → popover lists add row/column, Σ, ↑/↓, dedup, delete table; run Σ on numeric column, verify total row. Note: TipTap BubbleMenu may still render for selection state — SelectionBubble is suppressed in table state per Task 3.2, TableBubble suppression is this task's job if kept.
- [ ] **Step 2: Decide**
If parity holds: remove TableBubble (registry actions carry identical helpers). If any gap: keep TableBubble, document gap in commit body, skip removal.
- [ ] **Step 3: Verify + commit + deploy**
Suites + build + touch script. Commit: `Wave 5 Phase 3c: table actions folded into context dock (TableBubble removed)` (or `kept` variant per Step 2).

### Task 4.1: Final verification per phase + release notes input

**Files:**
- Modify: `web/src/i18n/en.json`, `web/src/i18n/fa.json` — sweep: every new key exists in both files (existing consistency test covers this; must pass).

- [ ] **Step 1: Full gate**
Run: `npm test && npm run verify && npm run test:cf && npm run build`.
Expected: all green (285 baseline + new wave5 tests), build clean.
- [ ] **Step 2: Touch matrix (final)**
Extend `/tmp/wave5-touch.mjs`: Tools sheet, wizard open→insert commission CSV, toolbar popover, wand palette, send menu (tap + long-press paths), selection bubble with bold active, dock in all six states, sheet swipe-down close. All PASS at 390×844 touch.
- [ ] **Step 3: Desktop sanity**
1440px viewport screenshot: centered modals, popovers anchored, no dock overlap with Send.
- [ ] **Step 4: Deploy + report**
`npm run deploy:cf`; report per-phase commits + versions; ELI15 + next steps (user beta: CSV wizard one-tap, dock states, sheet swipe).
- [ ] **Step 5: Release (only on user instruction)**
Standard flow: `release/v1.4.0` branch, bump, changelog in README, PR, CI, merge, tag, GitHub Release Latest. Not part of implementation approval — ask first.

---

## Self-Review

**Spec coverage:** Phase 0 → Task 0.2 (touch foundation + repro). Phase 1 → 1.2 split Send (incl. preset entry via 2.2), 1.3 selection popover, 1.4 wizard launcher + remembered options + sticky footer. Phase 2 → 2.1 Sheet shell/bottom sheets/keyboard height, 2.2 send menu sheet. Phase 3 → 3.1 context detection, 3.2 dock + registry lift, 3.3 pins/gutter/hints/disable/toolbar-collapse, 3.4 table parity fold. A11y (44px coarse, reduced motion, focus restore via onMouseDown pattern) → Global Constraints + 3.3 CSS. Desktop-unchanged → 2.1 breakpoint + 4.1 Step 3. Gaps: none identified. Header declutter is intentionally Phase-3-conditional per spec ("only after the dock proves itself") — handled as toolbar collapse in 3.3 rather than header surgery; flagging here as a deliberate simplification.

**Step scan:** Tasks 1.1/3.1 are TDD-shaped (failing test → implement → pass). 0.1 is evidence-gathering with exact assertions. Component tasks name exact files, props, and CSS breakpoints; ambiguous interactions (pin UX, SelectionBubble suppression in table state) are called out as builder decisions with the simpler option preferred. `/tmp/wave5-touch.mjs` is throwaway by design (not committed), consistent with prior CSV hunts.

**Type consistency:** `detectContext(editor): 'empty'|'selection'|'table'|'media'|'link'|'block'` used identically in 3.1/3.2. `isOutsideTap/withinOpenGuard` signatures fixed in 0.2, consumed in 2.1. `Sheet({ open, onClose, title, children, className })` fixed in 2.1, consumed in 2.2/3.x. `allowInTableCell` flag name consistent 1.1 → 3.2. localStorage keys: `tfr-csv-wizard-prefs`, `tfr-dock-pinned`, `tfr-hint-dock-*` — all fresh, no collisions with wave-4 keys.

**Review Focus coverage:** #1 → 0.2 tests; #2 → 2.1 Step 3 + 4.1 touch matrix; #3 → 1.1 + 3.1 tests; #4 → 3.3 Step 5 browser check; #5 → 1.2 Step 4 touch checks.

**Proportion:** Plan is longer than the spec (175-line spec) but each task produces an independently shippable phase; code blocks are signatures/assertions only, no transcripts.
