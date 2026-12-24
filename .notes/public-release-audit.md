# Hivora — public release audit (15 Dec 2026)

Branch `audit/public-release` (from main 0.67.0 `bdfe488`, PR #144 already merged) → **0.68.0**. App dev chat. No merges, deploys, migrations, edge-function deploys, payments or live-data changes were made. The live database and logs were only *read* (advisors, edge-function list, 24 h log counts).

## 1. Executive summary
Hivora is in good technical shape. A tour of every screen (25 app screens + first run + landing + legal + kitchen display, dark/light, 320/390/1280 px; 137 captures + 50 sheet captures) found **no page errors and no sideways scrolling anywhere**. Automated accessibility checks (axe-core, WCAG 2.2 AA) found only colour contrast in two places (fixed). The Money engine reconciles across every screen on 120 generated households, and the sample household's headline figures were checked by hand.

The audit found **two confusing Money figures that would alarm real users**, both now fixed:
- Categories said "Over budget £544.82" when no budget was over.
- Spare after budget said "£1,095.71 below your plan" for someone exactly on plan.

It also fixed a set of smaller usability and accessibility issues.

**Release decision: READY AFTER FIXES.**
- **Technical:** ready once this PR is merged and a short real-phone check is done (section 15).
- **Business/launch:** not ready. Gemini paid billing is still a blocker, and the Stripe descriptor, the RevenueCat annual product and a real purchase-path test are outstanding (section 17).

## 2. How it was audited
- **Screen tour:** `tour.js` (Playwright + axe-core 4, kept outside the repo; method summarised here).
  - Runs the real app with a realistic household: 5 bills (incl. direct debits and one in the Fun budget), 2 pay sources (one still to come), 4 budgets, 5 spends, tasks (incl. overdue), events, shopping, chores, notes, a key date, a meal plan with ingredients, a child with stars, and mood history.
  - Date fixed at Tue 15 Dec 2026 10:00. Premium account.
  - Each capture records page/console errors, sideways scroll, axe WCAG 2a/2aa/21aa/22aa violations and targets under 24 px.
- **Sheets:** 25 sheets opened in dark and light and scanned. A keyboard check opened 8 sheets with their real buttons (Enter) and checked where focus landed, and that Escape closes the sheet and returns focus.
- **Money:**
  - Hand calculation of the sample household.
  - `tests/money_scenarios_test.mjs` (now 55 checks), including the 13 reconciliation checks × 120 households from 0.67.0.
  - The new `tests/release_audit_ui_test.js` checks the same figures on screen.
- **Backend (read-only):** Supabase security + performance advisors, edge-function list and auth settings, 24 h logs (status codes, busiest endpoints), and a read of the edge-function and migration source.
- **Performance:** first load measured fast, and with ~1.6 Mbps / 150 ms latency / 4× CPU slowdown.
- **PWA:** check that every app module is precached and every import from main.js is cached.
- **Tests:** full suite via `tests/run-all.mjs`.

## 3. Screens inspected (all opened and looked at, not assumed)
| Screen | Sizes / themes | Result |
|---|---|---|
| Home | 390 dark/light, 320 light, 1280 dark | PASS (wording note H1; desktop note V8) |
| Planner | 390 d/l, 320, 1280 | PASS |
| Household Overview / Meals / Shopping / Chores / Helpers / Notes | 390 d/l, 320 (Overview, Helpers), 1280 | PASS after fix V1 |
| Money Overview | 390 d/l, 320, 1280 | PASS after fix M2 |
| Money Expenses › Categories | 390 d/l, 320, 1280 | PASS after fix M1 |
| Money Expenses › Transactions | 390 d/l, 320, 1280 | PASS |
| Money Expenses › Bills | 390 d/l, 1280 | PASS |
| Money Income | 390 d/l, 1280 | PASS after fix V2 |
| Wellbeing | 390 d/l, 1280 | PASS (V7 cosmetic) |
| Settings, Personalisation, Account, Notifications, AI, Privacy, Help, Paired displays | 390 d/l (+1280 for main ones) | PASS |
| Assistant | 390 d/l, 1280 | PARTIAL: shows "sign in to use"; live AI replies need a real account + network |
| Notification centre, Memory | 390 d/l | PASS |
| First run / auth gate | 390 d/l | PARTIAL: seen offline only ("Couldn't reach Hivora"); sign-in/up flows covered by existing auth tests, not visually here |
| Landing, Privacy, Terms | 390 + 1280 | PASS after contrast fix (V5); hero picture outdated (V9) |
| Kitchen display | 1280×800 day, 1024×768 night, 800×1280 portrait (sample data) | PASS after fix V4/V5 |
| 25 sheets (add bill/pay, spending, budget, payday, star, child, meal, task, appointment, quick add, Premium, auth…) | 390 d/l | PASS (Premium sheet content checked by existing premium_ui_test) |

## 4. Issues found (every one), with severity and status
| ID | Severity | Area | Issue | Status |
|---|---|---|---|---|
| M1 | **High** | Money › Categories | "Over budget £544.82" when no budget was over: the total compared £750 of budgets against *all* spending, including rent/bills in categories with no budget. | **Fixed**: `budgetSummary` adds budgeted-only totals (`budgetedFree`, `unbudgeted`, `unbudgetedBills`, `overCount`). The summary shows "Left to spend £550.89" and "£1,095.71 is in categories with no budget". |
| M2 | **High** | Money › Overview (+ kitchen display) | "£1,095.71 below your plan" for someone exactly on plan: plan = pay − budgets, ignoring bills outside a budget. | **Fixed**: plan = pay − budgets − bills outside a budget ("Right on your plan of £325.89"), and the sub-line names those bills. The kitchen display gets the same plan through `displayFigures().budget` (no database change). |
| A1 | Medium | Accessibility | "Add pay" and "Give a star" opened their sheets but left keyboard/screen-reader focus on the page behind. | **Fixed** in `Modal.open`: if nothing inside has focus after 160 ms, the sheet itself takes focus. No on-screen keyboard pops up. |
| V1 | Medium | Household tabs (small phones) | Tabs scroll sideways with no hint; at 320 px the selected tab (Helpers/Notes) was off-screen. | **Fixed**: picked tab scrolled into view, edge fade shows more tabs. |
| V4 | Medium | Kitchen display portrait | Long meal name pushed the meal card past its column. | **Fixed**: `min-width:0` + wrapping. |
| V2 | Low | Money › Income | "Expected in December" for pay already in (Overview says "£1,850.00 in, £321.60 still to come"). | **Fixed**: same engine figure + wording as Overview. |
| V5 | Low | Contrast | Landing eyebrow text (4.4:1); display "Goal reached" gold on white (2.4:1) and goal line on pink rows. | **Fixed**: axe now clean. |
| V6 | Low | Tap size | "Change dates" 22 px tall (WCAG 2.5.8 = 24). | **Fixed**: 32 px. |
| A2 | Low | Accessibility | "How Money works" scroll area not reachable by keyboard. | **Fixed**: `tabindex="0"` + label. |
| H1 | Low | Home wording | Today card "1 task today · 1 overdue" vs Daily overview "2 tasks to go" vs Daily summary "0 of 2 tasks today" (overdue counted as "today"). | Open: wording only. Recommend "2 to do (1 overdue)". |
| V3 | Low | Settings | Money labelled "Early preview" though it's a main feature. | **Not changed**: `stage2_ui_test` deliberately expects it. **Your decision**: keep or drop the label. |
| V7 | Low | Wellbeing | Water glasses wrap 7 + 1 at 390 px light. | Open (cosmetic). |
| V8 | Low | Desktop Home | Translucent "Ask AI" / + buttons float over the hexagon tiles. | Open, for Themes & design. |
| V9 | Low | Landing | Hero phone picture shows the pre-Hive look (blue, square tiles). | Open, for Themes & design / Marketing. |
| B1 | Medium | Backend perf (scale) | 68 RLS policies call `auth.uid()` per row (`auth_rls_initplan`). Fine now; slows with growth. | Open: needs a migration → **your approval** ("Deploy"). Prepare as one migration later. |
| B2 | Medium | Backend cost (scale) | Kitchen displays make ~13,000 `display_version` calls/day for 2 displays (every 10 s; already paused when hidden, once a minute on the night clock). At 1,000 households ≈ 6.5M/day. | Open: consider Supabase Realtime or a longer daytime interval before promoting the display widely. |
| S1 | Medium | Security | Leaked-password protection off (Auth setting). | Open: dashboard toggle, **you** (Authentication → Sign In / Providers → Password → "Prevent use of leaked passwords"). |
| S2 | Low | Security | `pg_net` in the public schema; no Content-Security-Policy (GitHub Pages can't send headers; a meta CSP needs real-device testing of login/payments first). | Open. |
| S3 | Low | Security | `dm_bill_shared(bill, circle)` callable by any signed-in user (needs both UUIDs, returns true/false). | Open: negligible; revoke in the next migration. |
| P1 | Low | Performance | First visit loads 76 separate modules (~1.45 MB raw, ~450 KB compressed): 0.5 s on fast, ~8.5 s on slow 3G + slow CPU. Cached after that (instant). | Open: lazy-load rarely used modules (admin, display pairing) later. |
| T1 | Low | Tests | `money_quickadd_ui_test` failed once under full-suite load, passes alone (20/20). | Known-flaky list. |

## 5. Financial calculation verification
- **Sample household, by hand (Tue 15 Dec, money month 1–31 Dec):**
  - Pay £1,850 (14th) + £321.60 (25th) = **£2,171.60**, of which £1,850.00 in and £321.60 still to come.
  - Bills £695 + £142 + £202.71 + £38 + £18 (payment before it was added) + £10.99 = **£1,106.70**: paid £855.00, due £251.70.
  - Spending **£188.12**.
  - Left = 2,171.60 − 1,106.70 − 188.12 = **£876.78**.
  - Budgets: food 450 − 107.32 = 342.68; transport 120 − 45 = 75; kids 100 − 12 = 88; fun 80 − 23.80 − 10.99 = 45.21. Still to spend = **£550.89**.
  - **Spare £325.89**.
  - Every one of these matched the screens: Overview, Timeline end, Bills tab, Transactions, Categories, the doughnut (67/15/10/4.3/2.3/1.2 %) and the Today card. Food per day £20.15 (342.68 ÷ 17 days, rounded down) matched too.
- **Plan after fix M2:** bills outside a budget = rent 695 + council 142 + EDF 202.71 + water 38 + phone 18 = £1,095.71. Plan = 2,171.60 − 750 − 1,095.71 = **£325.89** = Spare → "Right on your plan". Netflix (inside the Fun budget) isn't counted twice.
- **Second household:** `release_audit_ui_test`, hand-worked: Spare £743.89, Left to spend £432.61, £897.71 outside budgets, Income "£1,850.00 in, £321.60 still to come". All match on screen.
- **One engine:** every Money figure on the phone, the Today card and the kitchen display comes from `money-logic.js`. The display's only sum is the plan line (`in − budget`), and the phone now sends a `budget` value that makes it equal the phone's plan.
- **Scenario tests:** `money_scenarios_test.mjs` 55/55. Brief scenarios A–L, partner bills, date boundaries 2026–2028 × 7 pay setups, 31st/leap-day repeats, clock change, 13 reconciliation checks × 120 households, and 7 new audit checks (M1/M2). Mutation-checked in 0.67.0.
- **Not verifiable here:** live users' real figures (we don't read real user data).

## 6. UI/UX assessment
Consistent Golden Hive look across light and dark: rounded large cards, hexagon small details, readable at 320 px, no overflow. The strongest screens are Money (clear, reconciled), Household and Little Helpers.

Weak spots:
- Home repeats itself (the Today card, the Daily overview and the Daily summary all count tasks: H1, and the open "hide Daily overview" question).
- Desktop floating buttons (V8).
- The landing picture is out of date (V9).

New user journey: the welcome checklist (3 steps) is clear, and Money's setup card and payday nudge guide setup well. The sign-up screen itself was only seen offline here.

## 7. Accessibility findings
- **After fixes:** axe WCAG 2.2 AA is clean on all 137 screen captures and 50 sheet captures. The one exception is a sign-in switch button that is only empty when the sheet is opened without a mode, which the app never does.
- **Keyboard:**
  - Every sheet closes with Escape and returns focus to its opener.
  - Tab is trapped inside open sheets.
  - Focus now enters every sheet (fix A1).
- **Tap targets:** the only small control was "Change dates" (fixed). Other small links are inline text links, which WCAG 2.5.8 allows.
- **Not tested:** VoiceOver/TalkBack on a real phone, and 200% text zoom.

## 8. Security findings
- **RLS:** on for every table. Tables with no policies are server-only (admins, ai_settings, attempt logs, pairings, display_money, lifetime_grants), which is correct.
- **Public functions:** the anon-callable functions are the kitchen display functions, each guarded by a display token (+ PIN for Money/stars, with a 5-try lockout).
- **Admin stats:** checks `is_admin()`.
- **Webhooks:** the RevenueCat webhook and the notification cron check secrets with constant-time compares.
- **AI:** needs consent; its daily limit is enforced on the server by an atomic reserve.
- **Secrets:** only public keys are in the app.
- **XSS:** user text is escaped (`esc()`); toasts and confirm dialogs use textContent.
- **Open:** S1–S3.

## 9. Backend findings
Healthy:
- One HTTP error in 24 h (a missing avatar).
- Live migrations: 001–031 + 033. **032_display_money_budget is still not applied live**, so the display's plan line stays hidden until it is (it belongs to the other chat; ask before deploying).
- Open: B1, B2. Index notes: 3 foreign keys without an index, 3 unused indexes, 3 attempt tables without a primary key (all minor).

## 10. AI findings
Read from `supabase/functions/assistant/index.ts`:
- Consent is required.
- The plan is read on the server, and the daily limit is reserved atomically (429 when reached).
- Input is capped at 2,500 characters.
- 25 s provider timeout, and provider errors are mapped to friendly errors.
- Context is the person's own planner data only. Money records are never sent, and memories marked sensitive are excluded.
- Proposals are cleaned up and only applied when the user confirms.

**Not tested live** (no network to Gemini here). Launch blocker: Gemini is still on the free tier, whose terms don't allow UK users. Pay the £25 prepay (Launch to-do #1).

## 11. Subscription findings
- **Design:** server-authoritative. The browser never decides who is Premium. The RevenueCat webhook + API sync write `entitlements`, and `is_premium()` gates the server features. The live web key (`rcb_`) is configured, so purchases are possible.
- **Tested:** existing `premium_ui_test` (paywall, terms links, restore, lifetime) passes.
- **Not tested:** a real purchase, renewal, cancellation or refund (needs a real card; never done in an audit).
- **Outstanding:** Stripe descriptor still says ORVANE; RevenueCat annual product (£24.99 + 7-day trial) not set up; DMCC renewal reminders (Jan 2027).
- **Note:** Budget (Premium) is gated in the browser only. That's acceptable, because it only works on the person's own local data.

## 12. PWA findings
- Every app module is precached (95 entries, 0 missing).
- The service-worker safety and update-check tests pass.
- Wake lock and the kitchen display's offline copy are covered by existing tests.
- **Not tested on devices:** iOS add-to-home-screen behaviour, Fully Kiosk / Guided Access.

## 13. Performance findings
- **First load:** 0.5 s to usable on a fast link; about 8.5 s on slow 3G with a 4× slower CPU (P1). Repeat visits are instant from cache.
- No errors or warnings during the tour.
- **Backend:** B2 (display polling) is the main scaling cost.

## 14. Test results (actual runs, 15 Dec)
| Test | Result |
|---|---|
| Full suite `node tests/run-all.mjs` (121 files, frozen clock 2 Dec) | **118/121 PASS, exit 1**. Failures: `ui_regression.js` (sandbox has no internet: ERR_TUNNEL_CONNECTION_FAILED, known); `stage2_ui_test` (my Settings label change; reverted → 54/54 PASS); `money_quickadd_ui_test` (load: passes alone 20/20) |
| `money_scenarios_test.mjs` | PASS 55/55 |
| `money_logic_test.mjs` | PASS 168/168 |
| `release_audit_ui_test.js` (new) | PASS 15/15 |
| `stage2_ui_test.js` (after revert) | PASS 54/54 |
| `helpers_display_test.js` / `display_ui_test.js` (after display CSS) | PASS 29/29 / 37/37 |
| axe screen tour (137) + sheet tour (50) after fixes | PASS (one non-issue noted in section 7) |
| Real purchase, live AI reply, push notification on a phone, VoiceOver | NOT TESTED (needs real accounts/devices) |

## 15. Fixes implemented (0.68.0)
Files changed:
- `app/js/money-logic.js`: budgeted-only totals, plan includes bills outside a budget, display plan.
- `app/js/money.js`: Categories summary, Spare plan line, Income tab.
- `app/app.js`: focus into sheets; version.
- `app/js/household.js`: tab in view + edge hint.
- `app/index.html`: help scroll area.
- `app/styles.css`: Change dates height, tab fade, sheet focus.
- `app/display/display.css`: meal overflow, contrast.
- `site/landing.css`: eyebrow contrast.
- `app/js/whatsnew.js`, `app/service-worker.js`: version.
- `tests/money_scenarios_test.mjs`: +7.
- `tests/release_audit_ui_test.js`: new.
- `docs/audit-2026-12/*.png`: before/after screenshots.

No database change, no edge-function change, and no user data touched.

Before/after screenshots: `docs/audit-2026-12/` (before/after-categories, before-spare-below-plan / after-spare-on-plan, household tabs 320, display portrait meal).

## 16. Release blockers
**Technical:**
1. Merge 0.68.0 (this PR). Without it, real users see a false "over budget" and "below plan" (M1, M2).
2. Do a 15-minute check on your iPhone and Sonya's phone after merging (checklist below).

**Business/launch (from the status doc; unchanged by this audit):**
1. **Gemini paid billing (£25 prepay):** the AI runs on the free tier, which doesn't allow UK users. Blocker.
2. RevenueCat annual product + Stripe descriptor/name (still ORVANE).
3. A real purchase-path test on a fresh account (buy, restore, cancel).
4. Leaked-password protection on (S1, a 1-minute dashboard toggle).
5. Domain + Resend before wide promotion. Gmail SMTP caps ~500 emails/day and may land in spam.
6. Postal address in the terms; DMCC renewal reminders by January 2027.

## 17. Final decision

> **Update 15 Dec (section 19):** PR #145 is merged and verified on main: technically READY, business NOT READY.
- **Technical readiness: READY AFTER FIXES.** Merge 0.68.0, then do the phone checklist. No crashes, layout breaks or calculation errors remain that I could find, and the figures reconcile everywhere.
- **Business/launch readiness: NOT READY** until the Gemini billing, payments setup and purchase test are done.
- **Overall: READY AFTER FIXES.** A small private soft launch (10–20 people) is reasonable after the technical fixes plus Gemini billing. Public promotion should wait for payments + domain/email.

## 18. Outstanding items and recommendations
- **Needs your approval:**
  - B1 RLS performance migration (Deploy).
  - Applying 032 (other chat).
  - The "Early preview" label (V3).
  - Hiding the Daily overview by default (open since 10 Dec).
- **Design (Themes & design chat):** V8 desktop floating buttons, V9 landing picture, V7 water glasses, H1 Home wording.
- **Later engineering:** B2 display polling → Realtime; P1 lazy-loading; S2 meta CSP after real-device testing; the Money decisions in `claude/money-audit.md` (bank balance, received tick, buffer, refunds).

### Final release checklist (phone, after merging 0.68.0)
- [ ] Open Hivora on iPhone: What's new shows 0.68.0.
- [ ] Money › Expenses › Categories: no "Over budget" unless a budget really is over.
- [ ] Money › Overview: the Spare card plan line makes sense for your real bills.
- [ ] Household tabs on your phone: the selected tab is visible; swipe reaches Notes.
- [ ] Add pay / Give a star open normally.
- [ ] Kitchen display (tablet + laptop): meals, Little Helpers, Money PIN all fine.
- [ ] Sonya's phone: shared bills aren't double-counted (0.67.0) and her view matches.
- [ ] (Launch) Gemini paid, leaked-password protection on, real purchase test done.

## 19. Post-audit verification (15 Dec, ~11:00)

Luke asked for a final check of 0.68.0 before merging PR #145. **When this check started, PR #145 had already been merged** (main = `1f95159`, "Merge pull request #145"). So this verifies **main as it is now**. Main's files are identical to the tested branch head `2f01491` (`git diff` is empty). No other PRs are open, so nothing can conflict. Nothing was merged, deployed or changed in Supabase during this check.

### 1. Is 0.68.0 safe to merge / keep on main?
**SAFE TO MERGE.** It's already merged, and nothing in this check suggests reverting it. No regressions were found.

### 2. Full test suite (re-run on main, all 121 files)
- `node tests/run-all.mjs`: **116/121 passed** first time.
- The 5 failures, each investigated:

| File | Result | Cause |
|---|---|---|
| `ui_regression.js` | FAIL | Sandbox has no network (`cdn.jsdelivr.net` blocked, `ERR_TUNNEL_CONNECTION_FAILED`). Known; passes on GitHub. |
| `household_ui_test.js` | Timeout under load → **PASS 140/140** re-run | Known load-flaky. |
| `sharing_income_ui_test.js` | Timeout under load → **PASS** re-run | Known load-flaky. |
| `money_expenses_ui_test.js` | Timeout waiting for the Expenses tab under load → **PASS** re-run | Load only (the same check passed alone). New to the flaky list. |
| `display_money_phone_test.js` | Timeout; also failed in the 4-file re-run → **PASS 11/11 three times alone** | Known load-flaky (listed in the status doc). Not a regression: passes every time on its own. |

- **Effective result: 120/121 pass; the 1 remaining is the network-only test.**
- **Key suites:**
  - Money: `money_scenarios` 55/55, `money_logic` 168, `money_expenses_ui`, `money_ui`, `money_quickadd`.
  - Release audit: `release_audit_ui` 15/15 (re-run separately).
  - Other areas: Household 140/140; `display_ui` 37, `helpers_display` 29; `stage2` (Settings) 54; `release_guard` / `whatsnew` 18 (PWA / version); `widget_grid` 133.
- No test was changed in this check.

### 3. Remaining failures
None genuine. Only `ui_regression.js`, which can't run here because there's no network.

### 4. Visual verification
The Playwright tour was re-run on main:
- **Coverage:** 137 captures (all screens, light + dark, 320/390/1280, kitchen display day/night/portrait, landing).
- **Errors:** 0 page errors and 0 sideways scrolling.
- **Accessibility (axe-core WCAG 2.2 AA):** clean, except the same `#authSwitch` button-name hit on the sign-in sheet when the tour opens it directly. That's a tour artefact (see section 7).
- **Checked by eye:**

| Item | Light | Dark | Phone | Desktop | Result |
|---|---|---|---|---|---|
| Money › Categories (no false "Over budget", "£X is in categories with no budget") | ✓ | ✓ | ✓ 320/390 | ✓ | PASS |
| Money › Overview Spare "Right on your plan" + plan line | ✓ | ✓ | ✓ | ✓ | PASS |
| Household tabs at 320px (picked tab in view, fade) | ✓ | – | ✓ | – | PASS (+ test) |
| Add pay sheet focus / Escape returns focus | – | – | ✓ | – | PASS (test) |
| Give a star sheet focus | – | – | ✓ | – | PASS (test) |
| Kitchen display portrait 800×1280 (meal fits) | ✓ | – | – | – | PASS |
| Income "£1,850.00 in, £321.60 still to come" | ✓ | ✓ | ✓ | ✓ | PASS |
| Text contrast (display goal, landing eyebrow) | ✓ | ✓ | | | PASS (axe) |
| Change dates button ≥24px | ✓ | ✓ | ✓ | | PASS (test) |

### 5. Financial calculation verification
- **Fix M1, Categories:** "Left to spend" = what budgets have left; categories with no budget can't be "Over budget".
- **Fix M2, Spare after budget:** the plan = pay − budgets − bills outside a budget.
- **Same figure everywhere:** Money, the Today card (`moneyHeadline`) and the kitchen display (`displayFigures`) all call `spareAfterBudget()` in `money-logic.js`. The Today card passes `today` into `budgetSummary`, but that only sets "days left", not Spare.
- **Sample household, by hand (matches the screens):**
  - Plan: £2,171.60 − £750.00 − £1,095.71 = £325.89.
  - Spare: Left £876.78 − budgets still to spend £550.89 = £325.89 → "Right on your plan".
  - Spent: £855.00 bills paid + £188.12 logged = £1,043.12.
  - The Today card shows "£325.89 spare after budget".
- **Randomised check:** a one-off script, kept outside the repo, generated 20,000 random households (19,930 with a budget) through the real engine. **0 failures** on any of these properties:
  - `overCount` and `budgetedFree` only count categories with a budget.
  - A category without a budget is never "over".
  - plan = pay − budgets − bills outside a budget.
  - display `in − budget` = phone plan, and display spare = phone spare.
  - Today card = headline = spare.
  - **gap from plan = amount over budgets + spending in categories with no budget** (so being exactly on plan always reads as on plan).
- No Money features or model changes.

### 6. Regressions found
None.

### 7. Release safety
- **Version:** 0.68.0 in `app/app.js` and `service-worker.js` (`v0.68.0`); what's-new entry present (3 lines, each under 140 characters); release guard passes.
- **No new app files**, so the precache list is unchanged (still complete).
- **Paths:** the `docs/audit-2026-12/*.png` screenshots are outside `/app/` and use sample data only.
- **Branding:** no Orvane/DAYMATE in added user-facing lines.
- **Untouched areas:** no auth, sync, mapping, Supabase or edge-function files changed. No migrations in this release.
- **No secrets, debug code or test data in the app:** the only "secret" text matches are sentences in this report.
- **`#authSwitch`:** the tour's axe hit is from opening the sign-in sheet by script. In the normal app flow the button has text.

### 8. Design issues for the Themes & design chat (still present, not fixed here)
1. **Desktop:** the floating Ask AI / + buttons sit over the Home hexagon tiles (Overdue tile at 1280px).
2. **Landing:** the phone picture shows the old Home (Alex, 8 Dec, pre-Hive).
3. **Home task counts:** "1 Tasks left today" (tile) vs "1 task today · 1 overdue" (Today card) vs "2 tasks to go / 2 Remaining" (hero).
4. **Wellbeing:** the water glasses wrap 7 + 1 on a 390px phone.

### 9. Still outstanding (unchanged)
- **Technical, needs Luke's approval (not prepared):**
  - B1: RLS `auth_rls_initplan` performance migration.
  - Migration 032 not applied live (another chat's).
  - "Early preview" label.
  - Daily overview default.
- **Business launch blockers:**
  1. Gemini paid billing (£25 Prepay).
  2. RevenueCat annual product.
  3. Stripe descriptor ORVANE → Hivora.
  4. A real purchase test on a fresh account.
  5. Leaked-password protection on.
  6. Domain + Resend.

**Technical readiness: READY** (0.68.0 verified on main). **Business readiness: NOT READY** until the items above are done.
