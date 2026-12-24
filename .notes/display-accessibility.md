# Display & Accessibility (0.70.0, App dev chat, 15 Dec 2026)

Luke's brief: "Hivora – Global Display Scaling & Accessibility System" (15 Dec 12:06). PR #148, branch `feature/display-scaling`, version 0.70.0. No database change.

## 1. Architecture audit (before)
- `app/styles.css` (~2,900 lines) + `app/assistant.css`: ~3,560 fixed px values, 37 rem, 74 em. Font sizes 404, padding/margin/gap ~1,100, width/height/positions ~600, radii 225, shadows 181. Partial tokens existed (`--fs-*`, `--sp-*`, `--tap`, `--nav-h`, `--sidebar-w`, `--r-*`) but most rules didn't use them.
- Breakpoints: px media queries (small phones 340/360/380, desktop 900+). html had no font-size (browser default); body 16px.
- Per-device prefs: localStorage (`daymate:prefs`); theme/look applied before first paint by an inline script in index.html. Settings hub: `js/settings.js` pages.
- Kitchen display: separate CSS with its own fit/size system → left alone.

## 2. Plan (as built)
Three units on `:root`: `--px = 1px × --ui`, `--fpx = --px × --ui-text`, `--spx = --px × --ui-space`. A one-off script converted every size by property (font → `--fpx`, padding/margin/gap → `--spx`, sizes/positions → `--px`); borders, radii, shadows, outlines, transforms, filters, backgrounds/masks, `env()`, keyframes, media queries and 1–2px hairlines stay px. At the default every unit is exactly 1px → pixel-identical app.

## 3. Implementation
- `app/js/uiscale.js`: clean / vars / apply / save / read; per device (`daymate:display`); default = nothing stored. Text sizes Smaller 0.9, Default 1, Larger 1.15, Extra large 1.3. Compact: spacing × 0.75.
- Narrow screens: `effectiveSize()`: phones keep ≥ 300 points of layout (390px at 130% is the limit; 320px → 106.7%); desktop-width screens (≥ 900px) keep ≥ 900 points (1024px → ~114%, 1280px → 130%). Settings shows "This screen is narrow, so Hivora uses N% here".
- `data-ui-lt380/360/340` (screen ÷ display size) apply the small-phone layouts (twins of the max-width media queries, end of styles.css). `data-ui-big` (display × text ≥ 1.15): Money tabs and the Expenses switch scroll sideways, figure grids / headings / section heads / segmented controls / Quick add tiles wrap.
- Safeguards: inputs ≥ 16px (iPhone zooms smaller fields), task tick ≥ 24px, compact chips/tabs ≥ 32px and icon buttons ≥ 36px, long Account values wrap.
- Before first paint: inline script in index.html (same maths; `tests/uiscale_logic_test.mjs` checks parity at 7 widths).
- Settings › Preferences › Display & Accessibility (`#/more/display`): preview card, slider 80–130 step 5 (live while dragging, saved on release, keyboard arrows, `aria-valuetext`), %, Reset (disabled at default), Text size (radiogroup), Compact mode (switch), notes (this device only, offline, no account, browser zoom still works). Search: "display size", "text size", "compact".
- `uiscale.js` added to the service-worker precache (offline).

## 4. Tests
- `tests/uiscale_logic_test.mjs` 60/60: values, steps, limits, caps, flags, injection safety, pre-paint parity.
- `tests/css_units_test.mjs` 5/5: styles.css + assistant.css have no fixed px sizes (message says what to write); units defined; no zoom/transform scaling.
- `tests/display_scaling_ui_test.js` 49/49: settings (live preview, save on release, text size independence, compact keeps tap targets, 16px inputs, refresh persistence, reset, keyboard, search); 13 screens + Add pay sheet at 390px × 80/90/100/110/120/130%, 130% + XL, 100% + Smaller + compact, 320px 130% + XL + compact, 360px 125% + Larger, 1280px 80% compact / 130% XL, 1024px 130% Larger: no sideways scroll, nothing past the edge, buttons ≥ 24px, nav on screen, no errors; 320px cap; before first paint; themes; offline after refresh via the service worker.
- Full suite: 123/125 (ui_regression = no network in the sandbox; money_quickadd = load timeout, 20/20 alone).
- Outside the repo: pixel diff of 137 screens + 50 sheets vs main at 100% (identical except Settings' new row and What's new); scan of 780 screen + sheet checks across 15 combinations: no overflow, clipping, overlapping controls or page errors (the only small control is the sign-in switch when the auth sheet is opened by script, a known tour artefact).

## 5. Visual verification
Screenshots sent in chat: "Display sizes Money phone.png" (80 / 100 / 130 / 130 + XL), "Display settings and compact.png", "Display sizes desktop.png" (80% compact, 130% XL).

## 6. Files changed
app/styles.css, app/assistant.css (units + 0.70.0 block), app/js/uiscale.js (new), app/js/settings.js, app/js/main.js, app/index.html (pre-paint script), app/service-worker.js (version + precache), app/app.js (version), app/js/whatsnew.js, tests/uiscale_logic_test.mjs, tests/css_units_test.mjs, tests/display_scaling_ui_test.js.

## 7. Limitations
- Kitchen display not included (its own sizing).
- Names cut with "…" (1 line) or 2-line clamps stay truncated at big sizes (designed that way; full text on tap).
- Doesn't read iPhone's Dynamic Type / Android font size automatically; browser zoom works.
- Breakpoints stay real px: the desktop layout starts at 900px wide whatever the size (the cap keeps it from being squeezed).
- Narrow phones get less than 130% (shown on the page).
- Not checked on a real phone yet.
- Other chats must write new CSS sizes with the units (standing rule in the status doc; the test enforces it).
