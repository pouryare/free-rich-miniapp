# Wave 5 UX Design — Context-Aware Editor Chrome

Date: 2026-12-08
Status: awaiting approval

## Intent and why

The editor works well but its controls are scattered across three cupboards:
the top toolbar, the selection bubble, and the Tools sheet. Two concrete
problems were reported:

1. "Send rich message" does not read as a choice — the round button sends
   immediately, and the mode menu is hidden behind a text pill, right-click,
   and context-menu.
2. On mobile, panels (Tools sheet / wizard / popovers) close instantly when
   opened.

Goal: one context-aware floating button (thumb-reachable) whose popover shows
the actions that make sense for the current state — empty document, text
selection, block caret, table caret, media block, or link — with the CSV
wizard reachable in one tap, and a mobile sheet system that never closes on
the tap that opened it.

## Goals

- Fix the mobile instant-close bug with a touch-correct event foundation.
- Make Send an explicit split control: mode dropdown (Rich / Draft / Edit,
  plus preset and Schedule entry) visually separate from the send action.
- Expand the selection bubble into a full context popover: every mark with
  active state, link-aware actions, block conversions under "More".
- Add a unified floating context button with states for empty doc, selection,
  block, table, media, and link — reusing the same action registry as the
  toolbar and bubbles (single source, no duplicated logic).
- Promote the CSV wizard to a first-class sheet (direct launcher, remembered
  options, sticky Insert/Cancel while preview scrolls).
- On phones, render Tools / Settings / wizard / send menu / context actions
  as bottom sheets (drag handle, swipe-down close, safe-area padding,
  keyboard-aware height); desktop keeps centered modals.
- Touch-first accessibility: 40–44px targets on coarse pointers, pressed
  states on toggles, focus restore after popover actions, reduced-motion
  support, and a setting to hide the floating button.

## Non-goals

- No permanent CSV-only floating button (it would compete with Send for
  thumb space; CSV surfaces contextually and can be pinned instead).
- No backend, endpoint, or data-model changes. This wave is client-only.
- No new UI dependencies; build on the existing Popover, BubbleMenu, and
  sheet patterns.
- Desktop keeps its current modal/popover layout; the bottom-sheet treatment
  is phone-width only.

## Anti-goals (what would make this a failure)

- A floating button that covers the caret, the keyboard, or the Send circle.
- Context actions that lose the user's selection/focus after running.
- Two parallel action lists (toolbar vs. dock) drifting out of sync.
- Any surface that can still close on its own opening tap.

## Constraints (from recon)

- The mode pill already opens the send-mode menu, and the send button opens
  it on context-menu — but there is no explicit dropdown affordance and no
  long-press handler on touch. See `web/src/components/BottomBar.jsx`.
- The selection bubble exposes only Bold / Italic / Underline / Code /
  Spoiler / Link, and only Bold/Italic track active state. See
  `web/src/components/SelectionBubble.jsx`.
- Table actions live in a separate TipTap BubbleMenu. See
  `web/src/components/TableBubble.jsx`.
- The CSV wizard is embedded inside the Tools sheet, below the file row.
  See `web/src/components/ToolsSheet.jsx`.
- Suspected instant-close mechanism: popovers close on outside `mousedown`
  and on any window resize; sheets close on backdrop `mousedown`. Touch taps
  synthesize mouse events, and mobile keyboards/WebViews resize the viewport
  on focus — so "open" can immediately become "open → close". See
  `web/src/components/Popover.jsx` and the overlay handler in
  `web/src/components/ToolsSheet.jsx`.
- All formatting/insert actions already funnel through one registry in
  `web/src/editor/editor-actions.js`, which the toolbar, palette, and
  bubbles already share — the context dock can reuse it directly.

## Approaches considered

**A. Evolve current surfaces (chosen, as Phase 1).**
Split Send with a chevron on the mode segment; enlarge the selection bubble
with active states for every mark; promote a direct wizard launcher; fix
mobile closing. Lowest risk, fastest — but toolbar, bubbles, header, and
Tools remain separate systems.

**B. Unified context dock (chosen, as Phase 3).**
One floating button whose icon and popover change by context (empty /
selection / block / table / media / link), plus a block-gutter handle for
caret-only actions and pinned/frequent actions stored locally. Matches the
"exact floating button with popover" vision; needs A's action surface as its
building blocks, so it cannot land first without duplicating work.

**C. Mobile-first bottom sheets (chosen, as Phase 2).**
Tools, Settings, wizard, send menu, and context actions become bottom sheets
on phones. Best thumb ergonomics; broadest regression surface, so it lands
after the touch foundation and before the dock (the dock's popover should
render inside this sheet shell on mobile rather than being rebuilt twice).

All three compose: A is the surface upgrades, B is the context model, C is
the mobile container. Sequencing is the only real decision.

## Phasing

### Phase 0 — Touch foundation (bug fix first)
- Replace mousedown-only outside-close with pointer events; ignore the
  opening tap (timestamp guard) in Popover and sheet overlays.
- Reposition on `visualViewport` resize instead of closing; keep close only
  on Escape, outside pointer-down (post-guard), or explicit close.
- Restore editor focus/selection after popover actions.
- Reproduce first: mobile-viewport touch repro (tap Tools, tap a toolbar
  menu, open wizard) with an event trace; the repro must fail before and
  pass after.

### Phase 1 — Evolve surfaces (A)
- Split Send: mode segment shows current mode + chevron icon (arrow / draft
  / pencil per mode); tapping it opens the send sheet (Rich / Draft / Edit,
  destination preset, Schedule). Round button only sends. Keep long-press
  on the round button as a secondary path.
- Selection popover: all marks (Bold, Italic, Underline, Strike, Code,
  Spoiler, Mark, Sub, Sup) with active states, link actions when the
  selection is/contains a link, "More" row with block conversions
  (paragraph → heading/quote/list/checklist), clear-formatting; two-row or
  horizontally scrolling layout on narrow screens.
- Wizard launcher: "CSV table" entry points (empty-doc context, Tools file
  row) open the wizard sheet directly; remember last delimiter/header/
  normalize choices in localStorage; sticky Insert/Cancel footer.

### Phase 2 — Mobile bottom sheets (C)
- Shared Sheet component: drag handle, swipe-down-to-close (with vertical
  scroll conflict resolved in favor of the body scroll), safe-area padding,
  max-height follows the visual viewport so the keyboard does not cover
  inputs.
- Migrate Tools, Settings, wizard, and send menu to sheets under the phone
  breakpoint; desktop keeps centered modals with the same content.

### Phase 3 — Context dock (B)
- Floating button anchored above the bottom bar (inline-start), icon per
  state: wand (empty), styles (selection), block (caret), table, media,
  link. Popover content from the shared action registry, filtered by
  context; table actions (add row/column, Σ, sort, dedup, delete) move here
  from the table bubble once parity is verified.
- Block gutter handle at the active block edge opening the same popover.
- Pinned/frequent actions row (localStorage), first-use hints per context
  (shown once), setting to disable the button.
- Header declutter on small screens (RTL/Focus/Outline behind the dock or
  overflow) only after the dock proves itself; top toolbar hides while a
  selection popover is open to return vertical space.

## Verification criteria

- Mobile-viewport (touch) repro passes for: open/close Tools, wizard open →
  insert, toolbar menus, send menu, selection bubble — no instant-close.
- Selection popover shows correct active states for mixed formatting.
- Context dock shows the right action set for each of the six states.
- Desktop layout unchanged at ≥ breakpoint (visual check).
- Full suites green: `npm test`, `npm run verify`, `npm run test:cf`,
  plus build; then Cloudflare redeploy.

## Risks and mitigations

- TipTap BubbleMenu + custom dock both visible → suppress the dock in
  selection state, or fold selection into the dock entirely (Phase 3 call,
  decided during planning with a spike if needed).
- Swipe-down vs. body scroll conflicts in sheets → drag handle and header
  zones only initiate dismissal; body scroll stays native.
- Telegram WebView viewport quirks (keyboard resize) → `visualViewport`
  listeners, verified in a real mobile WebView test step, not only desktop
  emulation.
- Scope creep → phases are independently shippable; each ends with tests +
  deploy, and Phase 3 can be cut without invalidating 0–2.
