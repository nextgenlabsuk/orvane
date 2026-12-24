# Money audit — calculation model, findings, open decisions (15–16 Dec 2026, App dev chat)

Luke's brief: "Hivora – Complete Financial Calculation Audit, Money Engine & Accuracy Verification" (15 Dec 08:16). Stage 1 (audit) and stage 2 (fixes + tests) done in **0.67.0, PR #144** (branch `fix/money-engine`). 0.68.0 (PR #145): Categories counts only budgeted categories as over; Spare's plan includes bills outside a budget. **0.69.0 (PR #147): money you actually have vs expected pay** (Luke's brief "Separate Actual Available Money From Expected Future Income", 15 Dec 11:01; section below). **0.72.0 (PR #150): optional typed bank balance** (Luke, 16 Dec; section below).

## How the money system works (the model)
- **One engine:** `app/js/money-logic.js` (pure, whole pence, no floats in totals). Screens (`money.js`, `today-logic.js`, `display-money.js` → kitchen display) only format its results.
- **Records** (all in `household_info` via Store/sync, plus bill reminders):
  - Income `kind:'income'` {pence, freq monthly|fourweekly|fortnightly|weekly|once, date, createdAt, **got, gotTo** (0.69.0)}: a pay *schedule* plus which payments arrived. Stored in the row's value JSON as `r: { 'YYYY-MM-DD': [pence, 'day it arrived'?, 'confirm time to the minute'? (0.72.0)] }` (max 10, oldest folded into `c` = settled up to) — on the pay row itself, so it syncs, is shared with a partner with the pay, and goes when the pay is deleted. No database change (value ≤ 500 chars, kept under it).
  - Bills = reminders `kind:'bill'` {date, repeat, done}. Amount = `kind:'amount'` record (title = bill id; pence, dd, bc category). Repeats: finishing one creates the next; future ones are projected (`billsInRange`, `projected`); the payment before a repeating bill was added is a `backfill` (counts as paid). Partner's shared bills carry `ownerId`. Bills have no "paid at" time.
  - Spending `kind:'spend'` {pence > 0, cat, date, createdAt} (Premium logs it). No refunds, no transfers, no negative amounts.
  - Budgets `kind:'budget'` {title = category, pence}: limits only, never counted as spending.
  - **Bank balance `kind:'balance'` (0.72.0)** {pence (may be negative), at (ISO time typed), day, unpaid [bill ids], ahead [bill ids]}: value JSON `{a, t, d, u?, p?}`, kept under 500 chars (drops ids if needed). Private: not in SHARED_KINDS, so never shared; a partner's balance is ignored; not sent to the AI.
- **Money month:** `payCfg({day, end, dates})` → `periodFor(ym)` / `periodKeyFor(date)`. Every day is in exactly one month (tested 2026–2028, 7 setups).

## 0.72.0: the bank balance you type (Luke, 16 Dec)
- **Why:** Money said You have now £1,397.31 (pay since 14 Dec £2,013.80 − bills ticked £308.72 − spending £307.77) but the bank had about £900. The worked-out figure can't see direct debits that left without being ticked, unlogged spending, or money carried over. Luke picked **B** (typed balance) over leading with Safe to spend.
- **Rule:** with a balance, **You have now = balance + pay arrived since − bills paid since − spending logged since**. Safe to spend = have − bills still to pay this window; Projected = safe + expected. Today card and display follow (same `safeToSpend`).
- **"Since" without double counting** (`sinceBalance`):
  - Pay: arrived on a later day, or the same day and confirmed (receipt `t`) at or after the balance minute. Pay ticked inside the balance sheet gets no `t`, so it counts as already in the balance.
  - Spending: a later day, or the same day with `createdAt` after the balance time (exact).
  - Bills: once ticked paid, if due after the balance day, or in its `unpaid` snapshot (due by then, not ticked when typed). Bills already ticked for later dates when typed (`ahead`, paid early) are never taken off again.
- **Sheet `#m-balance`:** amount + "I'm overdrawn", a checklist of bills due by today not ticked + pay due by today not confirmed (tick what's happened), "Only on your account", Save, **Stop using a bank balance**. One record (replaced each save).
- **Overview:** without a balance the hero says it's worked out and can't see money already in the bank, with **Add bank balance**. With one: "Your bank balance from <when>, plus what's come in and gone out since", **Update balance**, after 7 days "Updated N days ago. Update it for an exact figure." How it's worked out starts from the balance.
- **Kitchen display:** sends in/bills/spending = changes since the balance and left = have; the display shows the difference as a "Bank balance" row. No migration (034 keeps the keys).
- **Open Banking (asked 16 Dec):** the only way to be exact automatically. GoCardless Bank Account Data (ex-Nordigen) free tier is closed to new signups; paid ~£100/month + £0.25 per connection; others paid/enterprise. Not worth it now; revisit if the typed balance isn't close enough.

## 0.69.0: money you have vs expected (the rule: money that hasn't reached the bank isn't money you have)
- **Payment state** `payState(inc, date, today)`: `in` (confirmed via got, or settled ≤ gotTo, or dated before **PAY_CONFIRM_FROM = 2026-12-16** (Luke: "count it all as received"), or dated before the pay was added — and never a date still to come unless confirmed early) · `missed` (confirmed didn't come, counts 0) · `late` (date passed, not confirmed: still expected) · `expected`. A date passing never makes pay "in".
- **You have now** `safeToSpend().have` = pay that arrived in the window − bills paid (ticked / direct debit / backfill) − spending logged (or the bank balance version above). **Expected** = expected + late pay in the window (`expectedList` with dates). **Projected** = have + expected − bills still to pay = safe + expected. **Safe to spend** = have − bills still to pay.
- **Month plan** (unchanged role): Money in = arrived + expected (`incomeIn` + `incomeToCome`), Left, Spare after budget (labelled "the month's plan", says how much expected pay it includes).
- **Forecast timeline** `moneyForecast(tl, st, today)`: starts from have; bills still to pay come off on their dates; expected/late pay goes on on its date; rows already counted and before today fold into Earlier; balances after today say "projected". Ends on Projected (payday set).
- **Headline** `moneyHeadline`: `have` (any pay or a bank balance) > `spare` > `left` > none. Today card: "You have £X now · £Y by payday". Kitchen display: in / bills / spending / left = have + have/expected/projected (migration 034 applied 15 Dec).
- **Did it arrive?** `payToConfirm(items, today)` (due today or late, last 45 days) → card on Money Overview: Yes / Different amount / Not yet (this phone, till tomorrow, pref `payAskLater`); payment sheet `#m-payin`. `markGot` / `unmarkGot` keyed by the payment's date → counts once. From 0.72.0 confirmations save the time (`t`).
- **Editing a pay** `keepHistory(old, today, payWindow().from)`: payments from earlier windows keep the amount that arrived; this window and what's expected follow the edit.
- **Not done (needs Deploy):** phone notification "Did X arrive?": new candidate function + notification type + `send-due-notifications` edge-function change + client parity in schedule.js.
- **Known limits:** pay that arrives early for a date in the NEXT money month counts in that month (use Change dates); a received record is shared with a partner if the pay is shared (either can confirm).

## Formulas (all per money month unless said)
- Money in (plan) `incomeTotal` = arrived + expected (missed = 0). `incomeIn` = arrived (state in); `incomeToCome` = expected + late.
- Bills `o.bills` = every bill payment in the month with an amount (paid + unpaid); `billsMissing` = no amount. Bills tab: `toPay` + `paid` = `o.bills`.
- Spending = logged spending in the month (Premium).
- **Left** = Money in − Bills − Spending (the month's plan; Free: Left after bills).
- Category (budgetSummary): spent = logged spending + paid bills in that category; due = unpaid bills; **free = limit − spent − due**; `pctUsed` uncapped; perDay inside the month only. 0.68.0: `budgetedFree` / `overCount` only for categories with a budget; `unbudgetedBills`.
- Budget still to spend `toCome` = Σ max(0, free) over budgeted categories.
- **Spare after budget** = Left − toCome; plan = pay − budgets − bills outside a budget (0.68.0).
- **Safe / have / projected:** see the 0.69.0 and 0.72.0 sections.
- Transactions: items + `dueTotal` = Categories spent + due.

## Bugs found and fixed
- 0.67.0: partner bill borrowed your amount; Timeline end ≠ Left; headline in 3 places; duplicate ids; capped %.
- 0.68.0: false "Over budget"; false "below plan".
- 0.69.0 (found while building): a future payment dated before the cut-off counted as in under a test clock; `payToConfirm` didn't flag late pay; editing a pay rewrote this month's history wrongly (fixed with keepHistory on the pay window).
- 0.72.0 (found while building): spending logged in the same minute before a balance was counted twice (fixed: exact createdAt comparison); bills ticked early would have come off a balance that already excluded them (fixed: `ahead` list); many unpaid ids could pass 500 chars (fixed: trimmed).

## Still open (decisions for Luke; not built)
- Phone notification for "Did it arrive?" (needs Deploy: migration + edge function).
- Pay window vs month with no payday set.
- Safety buffer; refunds/transfers; "looks like the same bill" hint for partner duplicates.
- Open Banking (paid; see 0.72.0).

## Tests
`tests/money_scenarios_test.mjs` (107): scenarios A–L, partner bills, date boundaries, 0.68.0 audit checks, 0.69.0 R1–R12, **0.72.0 bank balance (20: anchor, same-day pay/spend timing, unpaid snapshot, paid early, overdrawn, newest/own only, display, storage round trip and 500-char cap, never shared)**, 15 reconciliation checks on 120 generated households (a quarter now with a balance). `tests/money_received_ui_test.js` (34). `tests/money_balance_ui_test.js` (19): the balance flow on screen. SQL: `supabase/tests/display_money_have_test.sql` (034).
