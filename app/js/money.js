/* ==========================================================================
   Hivora — Money (part 1: bills). Free for everyone.
   Bills are reminders of kind "bill"; each can have an optional amount, kept as a small
   household_info record (see money-logic.js). Local-first and private to the signed-in person.
   ========================================================================== */
import { ddDue, setMoneyOwner, bankBalance, balanceChecklist, balanceRecord, payWindow, payToConfirm, markGot, unmarkGot, keepHistory, moneyForecast, payState, spareAfterBudget, pctLabel, spendBreakdown, spendCompare, monthTransactions, cleanBillCat, directDebitsDue, safeToSpend, moneyTimeline, inheritAmounts, BUDGET_CATS, INCOME_FREQS, MAX_SPEND_RECORDS, freqLabel, incomeInRange, monthOverview, nextPay, amountMap, billGroups, budgetMap, budgetSummary, catLabel, cleanPayDay, payCfg, isPayMonth, okDates, billsInRange, dueLabel, formatPence, monthSummary, ordinal, parseAmount, penceToInput, periodFor, periodKeyFor, periodLabel, shiftMonth, spendInRange, suggestedPayDay } from './money-logic.js';
import { readP, writeP } from './look.js';
import { trolley } from './shopping-logic.js';
import { Duplicates } from './duplicates.js';
import { addDays } from './household-logic.js';
import { receiptMonths, receiptTotal } from './receipt-logic.js';
import { getPref, setPref } from './prefs.js';

import { makeSharedDot } from './shared-dot.js';
export function initMoney(DM) {
  const sharedDot = makeSharedDot(DM);
  const { Store, UI, Modal, Entitlements, Account } = DM;
  setMoneyOwner(() => (Account.user && Account.user.id) || '');   // 0.67.0: a partner's bill never borrows your amount
  const { $, esc, icon, todayStr } = DM.helpers;
  if (!$('#mnSpForm')) return;                         // no Money sheets on this page
  const payDay = () => cleanPayDay(readP(DM).payDay);      // 1 = calendar month; 2-31 = the month runs payday to payday (synced with the account)
  /** The whole pay setup (0.52.0): start day, optional end day, and months whose dates were changed. */
  const pay = () => { const P = readP(DM); return payCfg({ day: P.payDay, end: P.payEnd, dates: P.payDates }); };
  const payKey = () => JSON.stringify(pay());
  let tab = 'overview', month = periodKeyFor(todayStr(), pay()), spendId = '', budgetCat = '', incomeId = '', shownPayDay = payKey();
  let txCat = '', sliceCat = '';                          // 0.66.0: Transactions narrowed to one category; the doughnut slice picked
  const EXP = ['budget', 'tx', 'bills', 'receipts'];   // 0.99.3: + Receipts                  // the three Expenses views (budget = Categories)
  const range = () => periodFor(month, pay());
  /** Short name for the money month on screen: "December" or "14 Dec – 13 Jan". */
  const pName = () => (!isPayMonth(pay()) ? periodLabel(month, 1).split(' ')[0] : periodLabel(month, pay()));

  const monthName = () => new Date().toLocaleDateString('en-GB', { month: 'long' });
  const shortD = (d) => { try { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); } catch (_) { return d; } };
  const niceDate = (d) => { try { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); } catch (_) { return d; } };

  /** One bill on the Bills tab. `x` = { bill, date, projected, backfill } from billsInRange (0.52.0: the row's own date,
   *  so a repeat that isn't created yet shows on its date in that pay month). */
  function billRow(x, amounts, today) {
    const b = x.bill, date = x.date || b.date, a = amounts.get(b.id);
    const isPaid = x.backfill || (!x.projected && b.done) || ddDue(a, { ...x, date }, today), real = !x.projected;   // 0.100.2: a direct debit is paid from midnight on its day
    const st = isPaid ? 'paid' : date < today ? 'overdue' : 'open';
    const meta = isPaid ? `<span class="mn-paidtag">${icon('check')}Paid</span> · ${x.backfill ? 'before you added it · ' : !b.done && !x.backfill ? 'went out ' : 'was due '}${esc(niceDate(date))}`
      : `${esc(dueLabel(date, today))} · ${esc(niceDate(date))}${x.projected ? ' · Repeats' : ''}`;
    const btn = !real || (isPaid && !b.done) ? '' : b.done
      ? `<button type="button" class="mn-markpaid mn-markpaid--undo" data-action="mn-paid" aria-label="Mark ${esc(b.title)} as not paid">Undo</button>`
      : `<button type="button" class="mn-markpaid" data-action="mn-paid" aria-label="Mark ${esc(b.title)} as paid">Mark paid</button>`;
    return `<li class="mn-row mn-row--bill mn-row--${st}${real ? '' : ' mn-row--repeat'}" data-id="${esc(b.id)}">
      <button type="button" class="mn-row__main" data-action="edit-reminder" aria-label="Edit ${esc(b.title)}">
        <span class="mn-row__title">${esc(b.title)}${sharedDot(b)}</span>
        <span class="mn-row__meta">${meta}${a && a.dd ? ' · <span class="mn-ddtag">Direct debit</span>' : ''}</span>
      </button>
      <div class="mn-row__side">
        <button type="button" class="mn-amt${a ? '' : ' mn-amt--add'}" data-action="mn-amount" aria-label="${a ? `Amount ${formatPence(a.pence)}, tap to change` : `Add an amount for ${esc(b.title)}`}">${a ? esc(formatPence(a.pence)) : '+ Amount'}</button>
        ${btn}
      </div>
    </li>`;
  }
  const section = (heading, list, amounts, today, cls = '', extra = '') => list.length
    ? `<section class="section mn-sec ${cls}"><div class="section__head"><h2>${heading}<span class="hh-count">${list.length}</span></h2>${extra}</div><ul class="hh-list">${list.map((x) => billRow(x, amounts, today)).join('')}</ul></section>` : '';

  /** 0.52.0: the Bills tab shows one pay month at a time (payday to the day before the next one), with arrows.
   *  Unpaid bills from before this month are tucked into one tap-to-open line and left out of the totals. */
  function billsHtml() {
    const today = todayStr(), P = pay();
    const bills = Store.state.reminders.filter((r) => r.kind === 'bill');
    const amounts = inheritAmounts(Store.state.reminders, amountMap(Store.state.household));
    const p = periodFor(month, P), nowKey = periodKeyFor(today, P), isNow = month === nowKey, isPast = month < nowKey;
    const s = monthSummary(bills, amounts, today, P, month);
    const byDate = (x, y) => x.date.localeCompare(y.date) || String(x.bill.title).localeCompare(String(y.bill.title));
    const rows = billsInRange(bills, p.from, p.to).sort(byDate);
    const g = { overdue: [], soon: [], later: [], paid: [] }, soonTo = (() => { const [y, m, d] = today.split('-').map(Number); const t = new Date(y, m - 1, d + 7); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; })();
    for (const x of rows) {
      if (x.backfill || (!x.projected && x.bill.done)) g.paid.push(x);
      else if (x.date < today) g.overdue.push(x);
      else if (x.date <= soonTo) g.soon.push(x);
      else g.later.push(x);
    }
    g.paid.reverse();
    const older = isNow ? bills.filter((b) => !b.done && b.date < p.from).sort((x, y) => x.date.localeCompare(y.date)).map((b) => ({ bill: b, date: b.date, projected: false })) : [];
    const plain = !isPayMonth(P);
    const sumLabel = isNow ? (plain ? `Still to pay in ${esc(monthName())}` : `Still to pay by ${esc(shortD(p.to))}`) : isPast ? 'Not marked paid' : 'To pay this month';
    const overdueAll = g.overdue.filter((x) => !x.projected);
    return `${monthNav()}
      <div class="card mn-sum" aria-label="${esc(periodLabel(month, P))} summary">
        <div class="mn-sum__grid">
          <div><small>${sumLabel}</small><strong>${esc(formatPence(s.toPay))}</strong></div>
          <div><small>Paid${isNow ? ' so far' : ''}</small><strong>${esc(formatPence(s.paid))}</strong></div>
        </div>
        <p class="fine">${s.open ? `${s.open} ${s.open === 1 ? 'bill' : 'bills'} to pay${s.missing ? `. ${s.missing} ${s.missing === 1 ? 'has' : 'have'} no amount yet, so the total is a little low.` : '.'}` : rows.length ? (plain ? 'Nothing left to pay this month.' : 'Nothing left to pay before payday.') : 'No bills in this pay month.'}</p>
      </div>
      <div class="mn-actions"><button type="button" class="btn btn--primary" data-action="mn-add" data-dir="out">${icon('plus')} Add a bill</button></div>
      ${!bills.length ? `<div class="empty"><div class="empty__art">${icon('receipt')}</div><h3>No bills yet</h3><p>Add rent, council tax, energy, phone: anything you pay regularly. Hivora will remind you before it’s due.</p></div>` : ''}
      ${older.length ? `<details class="card mn-older"><summary>${icon('info')}<span><b>${older.length} unpaid from before this pay month</b>${s.olderPence ? ` · ${esc(formatPence(s.olderPence))}` : ''}<small>Not counted in this month. Tap to see.</small></span></summary><ul class="hh-list">${older.map((x) => billRow(x, amounts, today)).join('')}</ul></details>` : ''}
      ${section('Overdue', g.overdue, amounts, today, 'mn-sec--overdue', overdueAll.length > 1 ? `<button type="button" class="btn btn--sm" data-action="mn-paid-all">${icon('check')} All paid</button>` : '')}
      ${section('Due in the next 7 days', g.soon, amounts, today, 'mn-sec--soon')}
      ${section(isNow ? 'Later this month' : 'Coming up', g.later, amounts, today, 'mn-sec--later')}
      ${section('Paid', g.paid, amounts, today, 'mn-sec--paid')}
      <p class="fine mn-note">Amounts are optional and stay private to your account.</p>`;
  }

  /* 0.66.0: Overview · Expenses · Income. Expenses holds Categories ★ · Transactions ★ · Bills (the pages underneath keep
     their old ids, budget and bills, so saved page layouts and links still work). */
  const tabs = () => `<div class="mn-tabs mn-tabs--3" role="tablist" aria-label="Money sections">${[['overview', 'Overview'], ['expenses', 'Expenses'], ['income', 'Income']].map(([k, l]) => {
      const on = k === 'expenses' ? EXP.includes(tab) : tab === k;
      return `<button type="button" role="tab" class="mn-tab${on ? ' is-on' : ''}" aria-selected="${on}" data-action="mn-tab" data-tab="${k}">${l}</button>`; }).join('')}</div>
    ${EXP.includes(tab) ? `<div class="mn-sub" role="tablist" aria-label="Expenses">${[['budget', 'Categories'], ['tx', 'Transactions'], ['bills', 'Bills'], ['receipts', 'Receipts']].map(([k, l]) =>
      `<button type="button" role="tab" class="mn-sub__btn${tab === k ? ' is-on' : ''}" aria-selected="${tab === k}" data-action="mn-tab" data-tab="${k}">${l}${k === 'budget' || k === 'tx' ? ' <span class="mn-pro" aria-label="Premium">★</span>' : ''}</button>`).join('')}</div>` : ''}`;
  /** The view Expenses opens on: the last one used, else Categories with Premium and Bills without. */
  const expDefault = () => { const v = getPref('mnExpView'); return EXP.includes(v) ? v : Entitlements.has('budgeting') ? 'budget' : 'bills'; };
  const monthNav = () => `<div class="mn-month"><button type="button" class="icon-btn" data-action="mn-month" data-n="-1" aria-label="Previous month"><svg class="icon" style="transform:scaleX(-1)"><use href="#i-chevron"/></svg></button>
        <span class="mn-month__mid"><strong>${esc(periodLabel(month, pay()))}</strong><button type="button" class="mn-month__dates" data-action="mn-dates">${periodFor(month, pay()).own ? 'Your own dates · ' : ''}Change dates</button></span>
        <button type="button" class="icon-btn" data-action="mn-month" data-n="1" aria-label="Next month"><svg class="icon"><use href="#i-chevron"/></svg></button></div>`;

  /** 0.47.0: "Safe to spend until payday" headline, with a per-day figure. */
  /** 0.59.0: with a budget set, Spare after budget is the one big number. Left, the plan and a nudge to log spending sit under it. */
  /** 0.59.0: how Spare compares with the plan (pay minus the whole budget), in one sentence. */
  function planLine(diff, planned, sub) {
    const P = (n) => `${n < 0 ? '-' : ''}${esc(formatPence(Math.abs(n)))}`;
    const cls = diff < 0 ? 'below' : diff > 0 ? 'above' : 'on';
    const text = diff < 0 ? `<b>${P(-diff)} below</b> your plan of ${P(planned)}` : diff > 0 ? `<b>${P(diff)} above</b> your plan of ${P(planned)}` : `Right on your plan of ${P(planned)}`;
    return `<p class="mn-hero__plan mn-hero__plan--${cls}">${text}<small>${sub}</small></p>`;
  }
  function spareHero(sp, o) {
    const neg = sp.pence < 0, P = (n) => `${n < 0 ? '-' : ''}${esc(formatPence(Math.abs(n)))}`;
    return `<div class="card mn-sum mn-hero mn-hero--spare mn-hero--${neg ? 'neg' : 'pos'}">
        <small>${neg ? 'Short after your budgets' : 'After your budgets'} · ${isPayMonth(pay()) ? 'by payday' : 'by month end'}</small>
        <strong class="mn-hero__big">${P(sp.pence)}</strong>
        <p class="mn-hero__day">${P(o.left)} after bills and spending − ${P(sp.toCome)} your budgets can still spend</p>
        ${planLine(sp.pence - sp.planned, sp.planned, `Plan: pay ${P(o.incomeTotal)} − budgets ${P(sp.budget)}${sp.billsOutside ? ` − bills outside a budget ${P(sp.billsOutside)}` : ''}`)}
        ${sp.payToCome > 0 ? `<p class="fine mn-hero__tocome">Includes ${P(sp.payToCome)} of expected pay that hasn’t arrived yet.</p>` : ''}
        ${!sp.logged && sp.toCome > 0 ? `<div class="mn-hero__warn"><p>No spending logged this month, so all ${P(sp.toCome)} of your budget still counts as to spend. Log your shops to make this accurate.</p><button type="button" class="btn btn--sm" data-action="mn-spend-new">${icon('plus')} Add spending</button></div>` : ''}
      </div>`;
  }
  /* 0.69.0: lead with the money you actually have. Expected pay is shown next to it (with dates) and only goes into the
     projection, never into "You have now". Safe to spend (have − bills still to pay) stays, as its own line. */
  /** "Tue 16 Dec, 08:30" / "today, 08:30" for when the balance was typed */
  const balWhen = (b) => { const d = new Date(b.at); const t = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }); return b.day === todayStr() ? `today, ${t}` : `${shortD(b.day)}, ${t}`; };
  function haveHero(st, premium) {
    const Pm = (n) => `${n < 0 ? '-' : ''}${esc(formatPence(Math.abs(n)))}`, by = st.by === 'month' ? 'month end' : 'payday';
    const nextExp = st.expectedList[0], more = st.expectedList.length - 1;
    const expLine = nextExp ? `${esc(nextExp.title)} ${nextExp.state === 'late' ? `was due ${esc(shortD(nextExp.date))}, not confirmed` : esc(niceDate(nextExp.date))}${more > 0 ? ` + ${more} more` : ''}` : `Nothing more before ${by}`;
    return `<div class="card mn-sum mn-hero mn-hero--have mn-hero--${st.have < 0 ? 'neg' : 'pos'}">
        <small>You have now</small>
        <strong class="mn-hero__big">${Pm(st.have)}</strong>
        ${st.bank ? `<p class="mn-hero__day">Your bank balance from ${esc(balWhen(st.bank))}, plus what’s come in and gone out since.</p>
        <p class="mn-bal__row${st.bank.age >= 7 ? ' is-old' : ''}"><span>${st.bank.age >= 7 ? `Updated ${st.bank.age} days ago. Update it for an exact figure.` : `Bank balance ${Pm(st.bank.pence)} · ${esc(balWhen(st.bank))}`}</span><button type="button" class="btn btn--sm btn--ghost" data-action="mn-bal-open">Update balance</button></p>`
        : `<p class="mn-hero__day">Worked out from pay that has arrived, minus bills paid${premium ? ' and spending you logged' : ''}. It can’t see money already in your bank or bills you haven’t ticked.</p>
        <p class="mn-bal__row"><span>Add what’s in your bank for an exact figure.</span><button type="button" class="btn btn--sm btn--primary" data-action="mn-bal-open">Add bank balance</button></p>`}
        <div class="mn-have">
          <div class="mn-have__tile mn-have__tile--exp"><small>Coming in</small><b>+${esc(formatPence(st.expected))}</b><span>${expLine}</span></div>
          <div class="mn-have__tile mn-have__tile--proj${st.projected < 0 ? ' is-neg' : ''}"><small>By ${by}</small><b>${Pm(st.projected)}</b><span>After bills still to pay${st.expected ? ' and expected pay' : ''}. A forecast.</span></div>
        </div>
        <p class="fine mn-have__safe">${st.safe < 0 ? `Bills still to pay before ${by} are ${Pm(-st.safe)} more than you have.` : `Safe to spend until ${by}: <b>${Pm(st.safe)}</b>${st.perDay ? `, ${esc(formatPence(st.perDay))} a day for ${st.days} ${st.days === 1 ? 'day' : 'days'}` : ''}.`} Expected pay isn’t counted until it arrives.${st.missing ? ` ${st.missing === 1 ? 'One bill has' : `${st.missing} bills have`} no amount, so this may be a little high.` : ''}</p>
        <details class="mn-hero__how"><summary>How it’s worked out</summary><p class="fine">Hivora never connects to your bank: ${st.bank ? 'it starts from the balance you typed' : 'pay counts once you confirm it arrived'}.</p>
          <ul class="mn-how">${st.bank
            ? `<li><span>Bank balance, ${esc(balWhen(st.bank))}</span><b>${Pm(st.bank.pence)}</b></li><li><span>Pay that arrived since</span><b>+${esc(formatPence(st.bank.payIn))}</b></li><li><span>Bills paid since</span><b>-${esc(formatPence(st.bank.billsOut))}</b></li>${premium ? `<li><span>Spending logged since</span><b>-${esc(formatPence(st.bank.spent))}</b></li>` : ''}`
            : `<li><span>Pay that arrived since ${esc(shortD(st.from))}</span><b>+${esc(formatPence(st.moneyIn))}</b></li><li><span>Bills paid</span><b>-${esc(formatPence(st.billsPaid))}</b></li>${premium ? `<li><span>Spending logged</span><b>-${esc(formatPence(st.spending))}</b></li>` : ''}`}<li class="mn-how__sum"><span>You have now</span><b>${Pm(st.have)}</b></li>
            <li><span>Bills still to pay by ${esc(shortD(st.to))}</span><b>-${esc(formatPence(st.billsDue))}</b></li><li><span>Pay still coming by ${esc(shortD(st.to))}</span><b>+${esc(formatPence(st.expected))}</b></li><li class="mn-how__sum"><span>By ${by}</span><b>${Pm(st.projected)}</b></li></ul></details>
      </div>`;
  }
  /* 0.69.0: "Did it arrive?" for pay due today or late and not confirmed. "Not yet" hides it on this phone until tomorrow. */
  const laterKey = (p) => `${p.id}|${p.date}`;
  function askHtml(items, today) {
    const later = getPref('payAskLater') || {};
    const list = payToConfirm(items, today).filter((p) => !(later[laterKey(p)] && later[laterKey(p)] > today));
    if (!list.length) return '';
    const card = (p) => `<div class="card mn-ask" data-id="${esc(p.id)}" data-date="${esc(p.date)}">
        <p class="mn-ask__q"><b>Did ${esc(p.title)} arrive?</b><span>${esc(formatPence(p.planned))} expected ${p.date === today ? 'today' : esc(niceDate(p.date))}${p.state === 'late' ? ' · not confirmed yet' : ''}</span></p>
        <div class="mn-ask__btns"><button type="button" class="btn btn--sm btn--primary" data-action="mn-pay-got">Yes, it arrived</button><button type="button" class="btn btn--sm" data-action="mn-pay-open">Different amount</button><button type="button" class="btn btn--sm btn--ghost" data-action="mn-pay-later">Not yet</button></div></div>`;
    return list.slice(0, 2).map(card).join('') + (list.length > 2 ? `<p class="fine mn-note">${list.length - 2} more ${list.length - 2 === 1 ? 'payment' : 'payments'} to confirm: tap them in the Timeline.</p>` : '');
  }

  /** 0.47.0: pay and bills for the money month on one list, in date order, with a running total. */
  /** 0.100.2: bank holidays (Christmas…) move money a day or two early. Pay expected or a bill due in the next 7 days gets
   *  a one-tap "Arrived early" / "Paid early". A bill Hivora only works out (a repeat not made yet) can't be ticked. */
  function earlyBtn(r, today) {
    if (!(r.date > today && r.date <= addDays(today, 7))) return '';
    if (r.type === 'in' && r.state === 'expected') return `<button type="button" class="mn-early" data-action="mn-pay-got" aria-label="${esc(r.title)} arrived early">${icon('check')} Arrived early</button>`;
    if (r.type === 'out' && !r.paid && !r.projected) return `<button type="button" class="mn-early" data-action="mn-paid" aria-label="${esc(r.title)} paid early">${icon('check')} Paid early</button>`;
    return '';
  }
  function timelineHtml(items, amounts, today, st) {
    const tl = moneyTimeline(items, Store.state.reminders, amounts, month, pay(), today, true);   // 0.96.0: logged spending always counts
    if (!tl.rows.length) return '';
    const unpaid = (r) => r.type === 'out' && !r.paid;
    // 0.69.0: this month is a forecast that starts from what you actually have now (moneyForecast in money-logic): a bill
    // still to pay comes off on its date, expected pay goes on on its date, and nothing expected is in today's figure.
    if (st && st.hasPay) tl.end = moneyForecast(tl, st, today).end;
    else for (const r of tl.rows) r.past = r.past && !unpaid(r) && !(r.type === 'in' && (r.state === 'expected' || r.state === 'late'));
    const PAYST = { in: 'Received', expected: 'Expected', late: 'Late · not confirmed', missed: 'Didn’t come' };
    const row = (r) => {
      const st = r.type === 'in' ? `${PAYST[r.state] || 'Expected'}${r.state === 'in' && r.on && r.on !== r.date ? ` ${esc(shortD(r.on))}` : ''}${r.state === 'in' && r.planned !== r.pence ? ` (expected ${esc(formatPence(r.planned))})` : ''}` : r.paid ? 'Paid' : r.date < today ? 'Overdue' : r.date === today ? 'Due today' : 'Due';
      const amt = r.pence == null ? '<span class="mn-tl__noamt">No amount</span>' : r.state === 'missed' ? `<s>+${esc(formatPence(r.planned))}</s>` : `${r.type === 'in' ? '+' : '-'}${esc(formatPence(r.pence))}`;
      const act = r.type === 'in' ? 'mn-pay-open' : 'edit-reminder';
      return `<li class="mn-tl__row mn-tl__row--${r.type}${r.past ? ' is-past' : ''}${r.type === 'in' ? ` is-${r.state}` : ''}${r.type === 'out' && !r.paid && r.date < today ? ' is-overdue' : ''}" data-id="${esc(r.id)}" data-date="${esc(r.date)}">
        <button type="button" class="mn-tl__btn" data-action="${act}" aria-label="${esc(r.title)}, ${esc(niceDate(r.date))}, ${r.pence == null ? 'no amount' : `${r.type === 'in' ? 'in' : 'out'} ${formatPence(r.pence)}`}. Tap to edit">
          <span class="mn-tl__date"><b>${esc(String(Number(r.date.slice(8, 10))))}</b><small>${esc(niceDate(r.date).split(' ')[0].replace(',', ''))}</small></span>
          <span class="mn-tl__main"><span class="mn-tl__title">${esc(r.title)}</span><span class="mn-tl__meta">${r.paid ? `${icon('check')}` : ''}${esc(st)}${r.type === 'out' && r.dd ? ' · Direct debit' : ''}</span></span>
          <span class="mn-tl__amts"><span class="mn-tl__amt">${amt}</span>${r.balance == null ? '' : `<small class="mn-tl__bal${r.balance < 0 ? ' is-neg' : ''}${r.forecast ? ' is-forecast' : ''}">${r.balance < 0 ? '-' : ''}${esc(formatPence(Math.abs(r.balance)))} ${r.forecast ? 'by then' : 'now'}</small>`}</span>
        </button>${earlyBtn(r, today)}</li>`;
    };
    const past = tl.rows.filter((r) => r.past), rest = tl.rows.filter((r) => !r.past);
    const showToday = today >= tl.from && today <= tl.to;
    const earlier = past.length && rest.length && showToday
      ? `<details class="mn-tl__earlier"><summary>Earlier (${past.length})</summary><ul class="mn-tl__list">${past.map(row).join('')}</ul></details>`
      : '';
    const list = earlier ? rest : tl.rows;
    const todayLine = showToday && earlier ? `<li class="mn-tl__today" aria-hidden="true"><span>Today</span></li>` : '';
    return `<section class="card mn-tl" aria-label="Pay and bills in date order">
        <div class="mn-tl__head"><h2>Timeline</h2><small>${st && st.hasPay ? 'Your balance after each one' : 'Pay and bills, in date order'}</small></div>
        ${earlier}<ul class="mn-tl__list">${todayLine}${list.map(row).join('')}</ul>
        ${st && st.hasPay ? (tl.rows.some((r) => r.pence == null && !r.past) ? '<p class="fine mn-tl__end">Bills without an amount aren’t counted.</p>' : '') : `<p class="fine mn-tl__end">By ${esc(shortD(tl.to))}: <b class="${tl.end < 0 ? 'is-neg' : ''}">${tl.end < 0 ? '-' : ''}${esc(formatPence(Math.abs(tl.end)))}</b>${tl.rows.some((r) => r.pence == null) ? ' (bills without an amount aren’t counted)' : ''}</p>`}
      </section>`;
  }

  /* 0.67.0: say which pay has come in and which is still to come (Hivora counts pay as in once its date arrives). */
  function inSub(o) {
    const n = (c) => `${c} ${c === 1 ? 'payment' : 'payments'}`;
    if (!o.incomeCount) return 'No pay this month';
    // 0.69.0: "in" = arrived (confirmed); the rest is expected
    if (!o.incomeToComeCount) return o.incomeInCount ? `${n(o.incomeInCount)}, all in` : n(o.incomeCount);
    if (!o.incomeInCount) return `${n(o.incomeToComeCount)} expected`;
    return `${formatPence(o.incomeIn)} in, ${formatPence(o.incomeToCome)} expected`;
  }

  /* 0.96.0 (decision 2): free users log spending too. This card is where they see and fix this money month's spending
     (older months, the chart, categories and budgets stay Premium: the one Premium advert on this page sits here). */
  function freeSpendHtml(items) {
    const r = range(), list = items.filter((h) => h.kind === 'spend' && h.date >= r.from && h.date <= r.to)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    const total = list.reduce((n, e) => n + (e.pence || 0), 0), shown = list.slice(0, 5);
    const rows = shown.map((e) => `<li class="mn-tx" data-id="${esc(e.id)}"><button type="button" class="mn-tx__btn" data-action="mn-spend-edit" aria-label="Edit ${esc(e.title)}">${catIc(e.cat)}<span class="mn-tx__mid"><b>${esc(e.title)}</b><small>${esc(niceDate(e.date))}</small></span><span class="mn-tx__amt">-${esc(formatPence(e.pence))}</span></button></li>`).join('');
    return `<div class="card mn-fsp" id="mnFreeSpend">
        <div class="mn-fsp__head"><h3>Spending this month</h3><strong>${list.length ? '-' + esc(formatPence(total)) : ''}</strong></div>
        ${list.length ? `<ul class="mn-txs">${rows}</ul>${list.length > shown.length ? `<p class="fine">and ${list.length - shown.length} more this month</p>` : ''}`
          : '<p class="fine">Log a shop, fuel or a takeaway and Hivora takes it off, so you see what is really left.</p>'}
        <div class="mn-actions"><button type="button" class="btn btn--primary" data-action="mn-spend-new">${icon('plus')} Add spending</button></div>
        <p class="fine mn-fsp__pro">Spending by category, budgets and past months come with Premium. <button type="button" class="linkbtn" data-action="open-premium" data-feature="budgeting">See Premium</button></p>
      </div>`;
  }

  function overviewHtml() {
    const items = Store.state.household, amounts = inheritAmounts(Store.state.reminders, amountMap(items)), bills = Store.state.reminders.filter((r) => r.kind === 'bill');
    const premium = Entitlements.has('budgeting');
    // 0.96.0 (decision 2): logging spending is free, so it always counts in the figures; budgets stay Premium.
    const o = monthOverview(items, bills, amounts, month, true, pay(), todayStr());
    /* 0.55.0: Spare after budget = Left minus what each budget can still spend (only once a budget is set). 0.67.0: one formula, in money-logic. */
    const pd = payDay(), sug = suggestedPayDay(items);
    const nudge = pd === 1 && sug > 1 && getPref('payDayNudge') !== false
      ? `<div class="card mn-nudge"><p>Paid on the ${esc(ordinal(sug))}? Run each money month from payday to payday, so the bills you pay from one wage count together.</p>
          <div class="mn-actions mn-actions--two"><button type="button" class="btn btn--primary" data-action="mn-payday-use" data-day="${sug}">Start on the ${esc(ordinal(sug))}</button><button type="button" class="btn" data-action="mn-payday-later">Not now</button></div></div>` : '';
    const pdRow = `<button type="button" class="mn-pdrow" data-action="mn-payday" aria-label="Money month: ${pd === 1 ? 'calendar month' : `from the ${ordinal(pd)}`}. Tap to change">${icon('calendar')}<span>Money month: <b>${pd === 1 ? '1st to end of month' : `payday (${esc(ordinal(pd))}) to payday`}</b></span><em>Change</em></button>`;
    const nothing = !o.incomeCount && !o.billCount && !o.spending;
    const line = (label, val, cls = '', sub = '') => `<li class="mn-ov__row ${cls}"><span>${label}${sub ? `<small>${sub}</small>` : ''}</span><strong>${esc(val)}</strong></li>`;
    const next = nextPay(items, todayStr());
    const today = todayStr(), isNow = month === periodKeyFor(today, pay());
    const setup = setupHtml(items, pd);
    const st = isNow ? safeToSpend(items, Store.state.reminders, amounts, today, pay(), true) : null;
    // 0.69.0: You have now (+ Expected + Projected) leads; Spare after budget follows as the month's plan.
    // 0.73.0: Overview is about cash. Spare after budget moved to Expenses › Categories (as "After your budgets").
    const hero = st && st.hasPay ? haveHero(st, true) : '';
    return `${monthNav()}${setup || nudge}${isNow ? Duplicates.moneyNudge() : ''}${isNow ? askHtml(items, today) : ''}
      ${hero || `<div class="card mn-sum mn-hero mn-hero--${o.left < 0 ? 'neg' : 'pos'}"><small>${o.left < 0 ? (pd === 1 ? 'Short by the end of the month' : 'Short by payday') : (pd === 1 ? 'By the end of the month' : 'By payday')}</small>
        <strong class="mn-hero__big">${esc(formatPence(Math.abs(o.left)))}</strong>
        <p class="fine">${nothing ? 'Add your pay and your bills to see what is left each month.' : next ? `Next pay: ${esc(next.title)} on ${esc(niceDate(next.date))}.` : (pd === 1 ? 'No more pay expected this month.' : 'No more pay expected before the next money month.')}</p></div>`}
      ${timelineHtml(items, amounts, today, st)}
      ${hero ? '' : `<div class="card mn-ov"><ul class="mn-ov__list">
        ${line('Money in', `+${formatPence(o.incomeTotal)}`, 'mn-in', inSub(o))}
        ${line('Bills', `-${formatPence(o.bills)}`, 'mn-out', `${o.billCount} ${o.billCount === 1 ? 'bill' : 'bills'}${o.billsMissing ? `, ${o.billsMissing} without an amount` : ''}`)}
        ${line('Spending', `-${formatPence(o.spending)}`, 'mn-out', premium ? 'What you logged in Expenses' : 'What you logged')}
        <li class="mn-ov__row mn-ov__total"><span>${pd === 1 ? 'By month end' : 'By payday'}<small>After bills and spending${o.incomeToCome ? ' · if expected pay arrives' : ''}</small></span><strong>${o.left < 0 ? '-' : ''}${esc(formatPence(Math.abs(o.left)))}</strong></li>
      </ul></div>`}
      ${premium ? '' : freeSpendHtml(items)}
      <div class="mn-actions mn-actions--two"><button type="button" class="btn btn--primary" data-action="mn-add" data-dir="out">${icon('plus')} Add a bill</button><button type="button" class="btn" data-action="mn-add" data-dir="in">${icon('plus')} Add pay</button></div>
      ${o.billsMissing && !hero ? `<p class="fine mn-note">Bills without an amount are left out, so the total is a little low. Add amounts in Expenses › Bills.</p>` : ''}
      ${pdRow}
      <button type="button" class="mn-pdrow mn-helprow" data-action="mn-help">${icon('sparkles')}<span><b>How Money works</b>: adding pay and bills so the dates line up</span><em>Read</em></button>
      <p class="fine mn-note">Hivora never connects to your bank. You enter pay and bills yourself.</p>`;
  }

  /** 0.48.0: first-time setup, three steps, shown until there is pay and at least one bill. */
  function setupHtml(items, pd) {
    const hasPay = items.some((i) => i.kind === 'income'), hasBill = Store.state.reminders.some((r) => r.kind === 'bill');
    if (hasPay && hasBill) return '';
    const pdDone = pd > 1 || getPref('mnSetupPayday') === true;
    const step = (n, done, title, text, btn) => `<li class="mn-setup__step${done ? ' is-done' : ''}"><span class="mn-setup__n" aria-hidden="true">${done ? icon('check') : n}</span>
        <span class="mn-setup__txt"><b>${title}</b><small>${text}</small></span>${done ? '<span class="mn-setup__ok">Done</span>' : btn}</li>`;
    return `<div class="card mn-setup mn-nudge"><h2>Set up Money in 3 steps</h2><p class="fine">About two minutes. Then Hivora shows what’s safe to spend until payday.</p>
      <ol class="mn-setup__list">
        ${step(1, pdDone, 'Your payday', pd > 1 ? `Your month starts on the ${esc(ordinal(pd))}` : 'Paid monthly? Start your money month on payday', `<button type="button" class="btn btn--sm btn--primary" data-action="mn-payday">Set</button><button type="button" class="btn btn--sm btn--ghost" data-action="mn-setup-skip" aria-label="Skip: I'm not paid monthly">Skip</button>`)}
        ${step(2, hasPay, 'Your pay', 'Wages, Universal Credit, Child benefit…', `<button type="button" class="btn btn--sm btn--primary" data-action="mn-add" data-dir="in">Add</button>`)}
        ${step(3, hasBill, 'Your bills', 'Rent, council tax, energy… with amounts', `<button type="button" class="btn btn--sm btn--primary" data-action="mn-add" data-dir="out">Add</button>`)}
      </ol>
      <button type="button" class="btn btn--sm btn--ghost mn-setup__help" data-action="mn-help">How Money works</button></div>`;
  }

  const PAY_WORD = { in: 'Received', expected: 'Expected', late: 'Late · not confirmed', missed: 'Didn’t come' };
  function incomeHtml() {
    const items = Store.state.household, inc = items.filter((i) => i.kind === 'income').sort((a, b) => a.title.localeCompare(b.title));
    const r = range(), month_ = incomeInRange(items, r.from, r.to, todayStr());
    return `${monthNav()}
      ${(() => { const o = monthOverview(items, [], new Map(), month, false, pay(), todayStr());   // 0.68.0: same in / still to come as Overview
        return `<div class="card mn-sum"><div class="mn-sum__grid"><div><small>Pay in ${esc(pName())}</small><strong>${esc(formatPence(o.incomeTotal))}</strong></div><div><small>Payments</small><strong>${o.incomeCount}</strong></div></div>${o.incomeTotal ? `<p class="fine mn-sum__note">${esc(inSub(o))}</p>` : ''}</div>`; })()}
      <div class="mn-actions"><button type="button" class="btn btn--primary" data-action="mn-income-new">${icon('plus')} Add pay</button></div>
      ${inc.length ? `<section class="section mn-sec--pay"><div class="section__head"><h2>Your pay<span class="hh-count">${inc.length}</span></h2></div><ul class="hh-list">${inc.map((i) => `<li class="mn-row" data-id="${esc(i.id)}"><button type="button" class="mn-row__main" data-action="mn-income-edit" aria-label="Edit ${esc(i.title)}"><span class="mn-row__title">${esc(i.title)}${sharedDot(i)}</span><span class="mn-row__meta">${esc(freqLabel(i.freq))} · from ${esc(niceDate(i.date))}</span></button><span class="mn-amt mn-amt--static mn-amt--in">+${esc(formatPence(i.pence))}</span></li>`).join('')}</ul></section>`
        : `<div class="empty mn-sec--pay"><div class="empty__art">${icon('wallet')}</div><h3>No pay added yet</h3><p>Add your wages, benefits or any money that comes in. Hivora works out when it lands each month.</p></div>`}
      ${month_.length ? `<section class="section mn-sec--landing"><div class="section__head"><h2>Landing in ${esc(pName())}</h2></div><ul class="hh-list">${month_.map((p) => `<li class="mn-row mn-pay is-${p.state}" data-id="${esc(p.id)}" data-date="${esc(p.date)}"><button type="button" class="mn-row__main" data-action="mn-pay-open" aria-label="${esc(p.title)}, ${esc(niceDate(p.date))}: ${esc(PAY_WORD[p.state])}. Tap to confirm or change"><span class="mn-row__title">${esc(p.title)}</span><span class="mn-row__meta"><span class="mn-paytag mn-paytag--${p.state}">${esc(PAY_WORD[p.state])}</span> · ${esc(niceDate(p.date))}${p.state === 'in' && p.on && p.on !== p.date ? ` (arrived ${esc(shortD(p.on))})` : ''}</span></button><span class="mn-amt mn-amt--static mn-amt--in">${p.state === 'missed' ? `<s>+${esc(formatPence(p.planned))}</s>` : `+${esc(formatPence(p.pence))}`}</span>${(() => { const b = earlyBtn({ type: 'in', state: p.state, date: p.date, title: p.title }, todayStr()); return b ? `<span class="mn-break" aria-hidden="true"></span>${b}` : ''; })()}</li>`).join('')}</ul></section>` : ''}
      <p class="fine mn-note">A monthly pay on the 31st lands on the last day of shorter months.</p>`;
  }

  const lockHtml = () => `<div class="card mn-lock"><div class="empty__art">${icon('chart')}</div><h3>See where your money goes</h3>
        <p>Premium adds a spending chart, a breakdown by category and every transaction in one list. Set a monthly budget for food, bills, fun and more, and log what you spend in two taps.</p>
        <button type="button" class="btn btn--gold" data-action="open-premium" data-feature="budgeting">${icon('sparkles')} See Premium</button>
        <p class="fine">Your bills stay free. Everything you enter is private to your account.</p></div>`;
  const budgetData = (ym = month) => {
    const items = Store.state.household, amounts = inheritAmounts(Store.state.reminders, amountMap(items));
    return budgetSummary(items, Store.state.reminders.filter((r) => r.kind === 'bill'), amounts, ym, pay(), todayStr());
  };
  const CAT_ICON = { food: 'utensils', bills: 'receipt', transport: 'car', home: 'home', kids: 'kid', fun: 'ticket', health: 'heart', other: 'dots' };
  const catIc = (cat) => `<span class="mn-ci" data-cat="${esc(cat)}">${icon(CAT_ICON[cat] || 'dots')}</span>`;
  const P = (n) => esc(formatPence(Math.abs(n)));
  /* 0.54.0: what you can really spend: what's left after bills still due, and per day for the rest of the month. */
  const leftLine = (r) => {
    if (!r.limit) return r.spent ? 'No budget set' : 'Nothing yet';
    if (r.state === 'over') return `<b class="is-neg">${P(r.spent - r.limit)} over budget</b>`;
    const main = r.due ? `${P(r.due)} still due · ${r.free < 0 ? `<b class="is-neg">${P(r.free)} short</b>` : `${P(r.free)} free`}` : `${P(r.free)} left of ${P(r.limit)}`;
    return `${main}${r.perDay ? ` · about ${esc(formatPence(r.perDay))} a day for ${r.daysLeft} ${r.daysLeft === 1 ? 'day' : 'days'}` : ''}`;
  };
  const prevName = () => (!isPayMonth(pay()) ? periodLabel(shiftMonth(month, -1), 1).split(' ')[0] : 'last month');
  /** The doughnut: one ring of slices (SVG circles with dashes), total or the picked category in the middle, legend underneath. */
  function chartHtml(b, br) {
    const R = 84, C = 2 * Math.PI * R, GAP = br.used > 1 ? 2.5 : 0;
    // 0.87.0 admin preview look (js/preview.js): a half-circle gauge. Slices are drawn half length on the same circle.
    const rootEl = document.documentElement, half = rootEl.dataset.preview === 'ledger' && rootEl.dataset.theme === 'light', K = half ? 0.5 : 1;
    const sel = br.rows.find((r) => r.cat === sliceCat && r.spent > 0);
    let off = 0;
    const slices = br.rows.filter((r) => r.spent > 0).map((r) => {
      const len = r.share * C, d = `<circle class="mn-slice${sel ? (sel.cat === r.cat ? ' is-on' : ' is-dim') : ''}" data-cat="${r.cat}" data-action="mn-slice" cx="100" cy="100" r="${R}" stroke-dasharray="${Math.max(0.01, (len - GAP) * K).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-off * K).toFixed(2)}"><title>${esc(r.label)}: ${esc(formatPence(r.spent))}, ${r.pctText}</title></circle>`;
      off += len; return d;
    }).join('');
    const cmp = spendCompare(b, budgetData(shiftMonth(month, -1)));
    const cmpText = !cmp ? '' : cmp.diff < 0 ? `${P(cmp.diff)} less than ${esc(prevName())}` : cmp.diff > 0 ? `${P(cmp.diff)} more than ${esc(prevName())}` : `Same as ${esc(prevName())}`;
    const mid = !br.total ? `<small>Spent</small><b>£0.00</b><span>Nothing yet this month</span>`
      : sel ? `<small>${esc(sel.label)}</small><b>${esc(formatPence(sel.spent))}</b><span>${sel.pctText} of spending</span>`
      : `<small>Spent</small><b>${esc(formatPence(br.total))}</b>${cmpText ? `<span class="mn-donut__cmp mn-donut__cmp--${cmp.diff > 0 ? 'up' : 'down'}">${cmpText}</span>` : ''}`;
    return `<section class="card mn-chart mn-sec--chart"><div class="mn-chart__head"><h2>Spending breakdown</h2><span class="fine">${br.total ? 'Tap a slice for the details' : ''}</span></div>
      <div class="mn-donut${half ? ' mn-donut--half' : ''}" role="img" aria-label="${br.total ? esc(br.rows.filter((r) => r.spent).map((r) => `${r.label} ${formatPence(r.spent)}, ${r.pctText}`).join('; ')) : 'No spending yet this month'}">
        <svg viewBox="0 0 200 200" aria-hidden="true"><circle class="mn-donut__track" cx="100" cy="100" r="${R}"${half ? ` stroke-dasharray="${(C / 2).toFixed(2)} ${C.toFixed(2)}"` : ''}/>${slices}</svg>
        <div class="mn-donut__mid" aria-live="polite">${mid}</div></div>
      ${br.total ? `<div class="mn-legend">${br.rows.filter((r) => r.spent > 0).map((r) => `<button type="button" class="mn-legend__i${sel && sel.cat === r.cat ? ' is-on' : ''}" data-action="mn-slice" data-cat="${r.cat}" aria-pressed="${!!(sel && sel.cat === r.cat)}"><i data-cat="${r.cat}"></i><span>${esc(r.label)}</span><em>${r.pctText}</em></button>`).join('')}</div>`
        : `<p class="fine mn-chart__empty">Log a shop or mark a bill paid and it shows here, split by category.</p>`}
      ${sel ? `<button type="button" class="btn btn--sm mn-chart__open" data-action="mn-cat-open" data-cat="${sel.cat}">See ${esc(sel.label)} transactions</button>` : ''}
    </section>`;
  }
  function budgetHtml() {
    if (!Entitlements.has('budgeting')) return lockHtml();
    const b = budgetData(), br = spendBreakdown(b), noBudget = !b.totalLimit;
    // 0.73.0: the month's plan lives here now (it's about budgets, not the cash you have)
    const spareCard = noBudget ? '' : (() => { const items = Store.state.household, amounts = inheritAmounts(Store.state.reminders, amountMap(items));
      const o = monthOverview(items, Store.state.reminders.filter((r) => r.kind === 'bill'), amounts, month, true, pay(), todayStr()); return spareHero(spareAfterBudget(o, b), o); })();
    const row = (r) => `<li class="mn-cat mn-cat--${r.state}${r.spent ? '' : ' is-zero'}" data-cat="${r.cat}"><button type="button" class="mn-cat__btn" data-action="mn-cat-open" aria-label="${esc(r.label)}: ${esc(formatPence(r.spent))} spent, ${r.pctText} of spending. Open its transactions">
        ${catIc(r.cat)}<span class="mn-cat__mid"><b>${esc(r.label)}</b><span class="mn-cat__left">${leftLine(r)}</span></span>
        <span class="mn-cat__amt"><b>${esc(formatPence(r.spent))}</b><small>${r.pctText}</small></span>
        ${r.limit ? `<span class="mn-bar" aria-hidden="true"><i style="width:${r.pct}%"></i>${r.duePct ? `<i class="mn-bar__due" style="width:${r.duePct}%"></i>` : ''}</span>` : ''}
      </button></li>`;
    return `${monthNav()}
      <div class="card mn-sum"><div class="mn-sum__grid${noBudget ? '' : ' mn-sum__grid--3'}">
        <div><small>Spent</small><strong class="mn-gold">${esc(formatPence(b.totalSpent))}</strong></div>
        ${noBudget ? '' : `<div><small>Still due</small><strong>${esc(formatPence(b.totalDue))}</strong></div>`}
        <div><small>${noBudget ? 'Budget' : b.budgetedFree >= 0 ? 'Budget left' : 'Over budget'}</small><strong${!noBudget && b.budgetedFree < 0 ? ' class="is-neg"' : ''}>${noBudget ? 'Not set' : P(b.budgetedFree)}</strong></div></div>
        <p class="fine">${noBudget ? 'Open a category below to set a monthly budget.' : `Budgets ${esc(formatPence(b.totalLimit))}. Budget left is what your budgets have left after the bills still due in them.${b.unbudgeted ? ` ${esc(formatPence(b.unbudgeted))} is in categories with no budget.` : ''}`} Spent = bills paid + spending you logged.</p></div>
      ${spareCard}
      ${chartHtml(b, br)}
      <section class="section mn-sec--cats"><div class="section__head"><h2>Spending by category</h2><span class="mn-count">${BUDGET_CATS.length} categories</span></div><ul class="mn-cats">${br.rows.map(row).join('')}</ul></section>
      <div class="mn-actions"><button type="button" class="btn btn--primary" data-action="mn-spend-new">${icon('plus')} Add spending</button></div>
      <p class="fine mn-note">Bills count under the budget category you gave them.</p>`;
  }
  /** Transactions: logged spending and paid bills, by day. Narrowed to one category from Categories (with its budget). */
  function txHtml() {
    if (!Entitlements.has('budgeting')) return lockHtml();
    const b = budgetData(), t = monthTransactions(b, txCat), r = txCat && b.rows.find((x) => x.cat === txCat);
    const row = (i) => i.type === 'spend'
      ? `<li class="mn-tx" data-id="${esc(i.id)}"><button type="button" class="mn-tx__btn" data-action="mn-spend-edit" aria-label="Edit ${esc(i.title)}">${catIc(i.cat)}<span class="mn-tx__mid"><b>${esc(i.title)}</b><small>${esc(i.label)}</small></span><span class="mn-tx__amt">−${esc(formatPence(i.pence))}</span></button></li>`
      : `<li class="mn-tx mn-tx--${i.type}" data-id="${esc(i.id)}"><button type="button" class="mn-tx__btn" data-action="mn-tx-bill" aria-label="Open the bill ${esc(i.title)}">${catIc(i.cat)}<span class="mn-tx__mid"><b>${esc(i.title)} <span class="mn-tag">Bill</span></b><small>${esc(i.label)}${i.type === 'due' ? ` · due ${esc(shortD(i.date))}` : ''}</small></span><span class="mn-tx__amt">${i.type === 'due' ? '' : '−'}${esc(formatPence(i.pence))}</span></button></li>`;
    const days = []; for (const i of t.items) { const last = days[days.length - 1]; if (last && last.date === i.date) last.items.push(i); else days.push({ date: i.date, items: [i] }); }
    const head = r ? `<div class="card mn-txcat">${catIc(r.cat)}<div class="mn-txcat__mid"><b>${esc(r.label)}</b><span>${esc(formatPence(r.spent))} spent${r.limit ? ` of ${esc(formatPence(r.limit))}` : ''} · ${pctLabel(r.spent, b.totalSpent)} of spending</span><small>${leftLine(r)}</small></div>
        <div class="mn-txcat__btns"><button type="button" class="btn btn--sm" data-action="mn-budget" data-cat="${r.cat}">${r.limit ? 'Edit budget' : 'Set budget'}</button><button type="button" class="link-btn" data-action="mn-cat-open" data-cat="">All categories</button></div></div>`
      : `<div class="card mn-sum"><div class="mn-sum__grid mn-sum__grid--3"><div><small>Spent</small><strong class="mn-gold">${esc(formatPence(t.total))}</strong></div><div><small>Logged</small><strong>${t.logged}</strong></div><div><small>Bills paid</small><strong>${t.bills}</strong></div></div>${t.due.length ? `<p class="mn-sum__due"><span>Still to pay</span><b>${esc(formatPence(t.dueTotal))}</b><small>${t.due.length} ${t.due.length === 1 ? 'bill' : 'bills'} with an amount, by ${esc(shortD(range().to))}</small></p>` : ''}</div>`;
    return `${monthNav()}${head}
      <div class="mn-actions"><button type="button" class="btn btn--primary" data-action="mn-spend-new">${icon('plus')} Add spending</button></div>
      <section class="section mn-sec--spend"><div class="section__head"><h2>${r ? 'Transactions' : 'All transactions'}${t.items.length ? `<span class="hh-count">${t.items.length}</span>` : ''}</h2></div>
        ${days.length ? days.map((d) => `<h3 class="mn-day">${esc(niceDate(d.date))}</h3><ul class="mn-txs">${d.items.map(row).join('')}</ul>`).join('') : `<div class="card hh-empty"><p>${r ? `Nothing in ${esc(r.label)} this month yet.` : 'Nothing spent this month yet. Log a shop, or mark a bill paid.'}</p></div>`}
      </section>
      ${t.due.length ? `<section class="section mn-sec--txdue"><div class="section__head"><h2>Still due<span class="hh-count">${t.due.length}</span></h2><span class="mn-txdue__total">${esc(formatPence(t.dueTotal))} left to pay</span></div><ul class="mn-txs">${t.due.map(row).join('')}</ul></section>` : ''}`;
  }

  /* 0.99.3: receipts saved by Scan a receipt (newest first, by month). Tapping one opens it (js/receipt.js). Shown to anyone who
     has some, so receipts scanned while on Premium stay readable; scanning itself is Premium. */
  function receiptsHtml() {
    const months = receiptMonths(Store.state.receipts || []);
    if (!months.length) return `<div class="card hh-empty rc-empty"><div class="empty__art">${icon('receipt')}</div><h3>No receipts yet</h3>
        <p>Scan a receipt from your shopping list and it’s kept here: the shop, the total and everything you bought.</p>
        <button type="button" class="btn btn--primary" data-action="receipt-scan">${icon('receipt')} Scan a receipt</button></div>`;
    return `<div class="mn-receipts-top"><button type="button" class="btn btn--sm btn--primary" data-action="receipt-scan">${icon('receipt')} Scan a receipt</button></div>` + months.map((m) => `<section class="section mn-sec--receipts">
        <div class="section__head"><h2>${esc(m.label)}<span class="hh-count">${m.count}</span></h2><span class="mn-txdue__total">${esc(formatPence(m.total))}</span></div>
        <ul class="mn-txs rc-list">${m.list.map((r) => { const t = receiptTotal(r); return `<li><button type="button" class="rc-row" data-action="receipt-open" data-id="${esc(r.id)}">
          <span class="rc-row__ic" aria-hidden="true">${icon('receipt')}</span>
          <span class="rc-row__main"><strong>${esc(r.store || 'Receipt')}</strong><small>${esc(niceDate(r.date))} · ${r.items.length} ${r.items.length === 1 ? 'item' : 'items'}</small></span>
          <span class="rc-row__amt">${t !== null ? esc(formatPence(t)) : ''}</span></button></li>`; }).join('')}</ul></section>`).join('')
      + `<p class="fine mn-note">Receipts are private to your account. The photo isn’t kept, only what was read from it.</p>`;
  }

  // 0.99.3: other screens (Shopping's "Past receipts") can open a Money view
  window.addEventListener('hivora:money-tab', (e) => { const t = e.detail && e.detail.tab; if (EXP.includes(t)) { tab = t; setPref('mnExpView', t); DM.views.renderAll(); } });

  function render(host) {
    if (payKey() !== shownPayDay) { shownPayDay = payKey(); month = periodKeyFor(todayStr(), pay()); }
    host.innerHTML = `${tabs()}<div class="mn-page" data-tab="${tab}">${tab === 'overview' ? overviewHtml() : tab === 'income' ? incomeHtml() : tab === 'bills' ? billsHtml() : tab === 'tx' ? txHtml() : tab === 'receipts' ? receiptsHtml() : budgetHtml()}</div>`;   // .mn-page: each tab's own rearrangeable layout (pagewidgets.js)
  }
  DM.registerRoute('money', { render });

  /* 0.53.0: each bill has a budget category (Bills unless you pick another), saved with its amount. */
  const catOptions = BUDGET_CATS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('');
  ['#mnAddBc', '#reminderBudgetCat'].forEach((sel) => { const el = $(sel); if (el) el.innerHTML = catOptions; });
  const billAmount = (billId) => amountMap(Store.state.household).get(billId) || inheritAmounts(Store.state.reminders, amountMap(Store.state.household)).get(billId) || null;
  /** Save a bill's budget category. Needs an amount (a bill with no amount adds nothing to the budget). */
  function setBillCat(billId, cat) {
    const bc = cleanBillCat(cat), own = amountMap(Store.state.household).get(billId);
    if (own) { if (own.bc !== bc) Store.update('household', own.recId, { bc }); return true; }
    const a = billAmount(billId);   // a repeating bill's next payment copies the last one: give it its own record now
    if (!a) return false;
    Store.add('household', { kind: 'amount', title: billId, text: '', pence: a.pence, dd: !!a.dd, bc });
    return true;
  }
  if (DM.setBillBudget) DM.setBillBudget({
    get: (billId) => {
      const a = billId ? billAmount(billId) : null, r = billId ? Store.get('reminders', billId) : null;
      const who = r && isTheirs(r) ? (((Account.circle && Account.circle.members) || []).find((m) => !m.me) || {}).name || 'Your partner' : '';
      return { cat: a ? cleanBillCat(a.bc) : 'bills', hasAmount: !!a, amountText: a ? penceToInput(a.pence) : '', dd: !!(a && a.dd), theirs: who };
    },
    set: setBillCat,
    parse: (text) => (String(text || '').trim() ? parseAmount(text) : ''),
    /** 0.57.0: save the Edit bill form's money bits. Blank amount = no amount of its own (direct debit and budget go too). */
    save: (billId, { pence, dd, cat }) => {
      const own = amountMap(Store.state.household).get(billId), bc = cleanBillCat(cat);
      if (pence === '') { if (own) Store.remove('household', own.recId); return; }
      if (own) { if (own.pence !== pence || own.dd !== !!dd || own.bc !== bc) Store.update('household', own.recId, { pence, dd: !!dd, bc }); }
      else Store.add('household', { kind: 'amount', title: billId, text: '', pence, dd: !!dd, bc });
      if (dd) setTimeout(autoPay, 300);
    },
  });
  /* A guess for quick-add picks, so car insurance lands in Transport and Netflix in Fun. */
  const PICK_CAT = { 'Car insurance': 'transport', Childcare: 'kids', Netflix: 'fun', Spotify: 'fun', Gym: 'health' };

  /* 0.73.0: the bill amount sheet is gone: the amount button opens Edit bill (amount, direct debit, category in one form). */
  /* spending sheet */
  const sp = { amount: $('#mnSpAmount'), cat: $('#mnSpCat'), note: $('#mnSpNote'), date: $('#mnSpDate'), err: $('#mnSpError'), form: $('#mnSpForm') };
  sp.cat.innerHTML = BUDGET_CATS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('');
  let shopKey = '';                                   // 0.75.0: set while logging what you paid for a shop
  function openSpend(id, shop = null) {
    const cur = id ? Store.get('household', id) : null; if (id && !cur) return;
    spendId = id || ''; shopKey = shop ? shop.key : '';
    $('#mnSpTitle').textContent = cur ? 'Edit spending' : shop ? 'What did you pay?' : 'Add spending';
    const info = $('#mnSpInfo');
    if (info) { info.hidden = !shop; info.textContent = shop ? `${shop.count} ${shop.count === 1 ? 'item' : 'items'} in your trolley: ${shop.text}` : ''; }
    sp.amount.value = cur ? penceToInput(cur.pence) : ''; sp.cat.value = cur ? cur.cat : 'food';
    sp.note.value = cur && cur.title !== catLabel(cur.cat) ? cur.title : shop ? 'Shopping' : '';
    const r = range(), t = todayStr();
    sp.date.value = cur ? cur.date : shop ? t : (t >= r.from && t <= r.to ? t : r.from);
    sp.err.textContent = ''; $('#mnSpDelete').hidden = !cur; $('#mnSpSave').textContent = cur || shop ? 'Save' : 'Add';
    Modal.open('m-spend', { focus: '#mnSpAmount' });
  }
  sp.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const pence = parseAmount(sp.amount.value);
    if (pence === null || pence < 1) { sp.err.textContent = 'Enter an amount like 12 or 12.50.'; sp.amount.focus(); return; }
    if (!sp.date.value) { sp.err.textContent = 'Pick a date.'; return; }
    const title = (sp.note.value || '').replace(/\s+/g, ' ').trim().slice(0, 80) || catLabel(sp.cat.value);
    const rec = { kind: 'spend', title, text: '', pence, date: sp.date.value, cat: sp.cat.value };
    if (spendId) Store.update('household', spendId, rec);
    else {
      // 0.73.0: only the last two years count towards the limit, and we never suggest deleting history (older entries stay saved)
      const since = (() => { const d = new Date(); d.setDate(d.getDate() - 730); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
      if (Store.state.household.filter((h) => h.kind === 'spend' && String(h.date || '') >= since).length >= MAX_SPEND_RECORDS) { sp.err.textContent = 'You’ve logged 3,000 things in the last two years, the most Hivora can hold at once. Everything you’ve logged stays saved.'; return; }
      Store.add('household', rec);
    }
    month = periodKeyFor(sp.date.value, pay());
    if (shopKey && !spendId) { setPref('shopPaid', { key: shopKey, pence, day: todayStr() }); DM.views.renderAll(); }
    const wasShop = !!shopKey && !spendId;
    Modal.close('m-spend'); spendId = ''; shopKey = '';
    UI.toast(wasShop ? `Shop saved: ${formatPence(pence)} in ${catLabel(rec.cat)}` : 'Spending saved');
  });
  /* income sheet */
  const ic = { name: $('#mnIcName'), amount: $('#mnIcAmount'), freq: $('#mnIcFreq'), date: $('#mnIcDate'), err: $('#mnIcError'), form: $('#mnIcForm') };
  ic.freq.innerHTML = INCOME_FREQS.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('');
  function openIncome(id) {
    const cur = id ? Store.get('household', id) : null; if (id && !cur) return;
    incomeId = id || '';
    $('#mnIcTitle').textContent = cur ? 'Edit pay' : 'Add pay';
    ic.name.value = cur ? cur.title : ''; ic.amount.value = cur ? penceToInput(cur.pence) : ''; ic.freq.value = cur ? cur.freq : 'monthly'; ic.date.value = cur ? cur.date : todayStr();
    const c = Account.circle, members = (c && c.members) || [], me = members.find((m) => m.me), other = members.find((m) => !m.me);
    const name = (other && other.name) || 'your partner', foreign = !!(cur && cur.ownerId && me && cur.ownerId !== me.id), can = !!(c && c.incomeShare);
    $('#mnIcShareRow').hidden = !can; $('#mnIcShareHint').hidden = !can;
    if (can) {
      $('#mnIcShare').checked = !!(cur && cur.circleId && cur.circleId === c.id); $('#mnIcShare').disabled = foreign;
      $('#mnIcShareText').textContent = foreign ? `Shared by ${name}` : `Share with ${name}`;
      $('#mnIcShareHint').textContent = foreign ? `${name} added this. You can change it.` : `${name} will see this pay and its amount, and can change it. Spending and budgets stay private.`;
    }
    ic.err.textContent = ''; $('#mnIcDelete').hidden = !cur; $('#mnIcSave').textContent = cur ? 'Save' : 'Add';
    Modal.open('m-income', { focus: '#mnIcName' });
  }
  ic.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = (ic.name.value || '').replace(/\s+/g, ' ').trim().slice(0, 80), pence = parseAmount(ic.amount.value);
    if (!title) { ic.err.textContent = 'Give it a name, like Wages.'; ic.name.focus(); return; }
    if (pence === null || pence < 1) { ic.err.textContent = 'Enter an amount like 1450 or 1450.50.'; ic.amount.focus(); return; }
    if (!ic.date.value) { ic.err.textContent = 'Pick a pay date. For a regular pay, any one date it lands on.'; return; }
    const rec = { kind: 'income', title, text: '', pence, freq: ic.freq.value, date: ic.date.value };
    const prior = incomeId ? Store.get('household', incomeId) : null, c = Account.circle, shareRow = !$('#mnIcShareRow').hidden;
    const theirs = !!(prior && prior.ownerId && c && (c.members || []).some((m) => m.me && m.id !== prior.ownerId));
    if (shareRow && !theirs) rec.circleId = $('#mnIcShare').checked ? c.id : '';
    // 0.69.0: an edit (pay rise, new date) only changes what is still expected: payments that already arrived keep their amount
    if (prior && (prior.pence !== rec.pence || prior.date !== rec.date || prior.freq !== rec.freq)) Object.assign(rec, keepHistory(prior, todayStr(), payWindow(Store.state.household, todayStr(), pay()).from));   // the window "You have now" uses
    if (incomeId) Store.update('household', incomeId, rec); else Store.add('household', rec);
    Modal.close('m-income'); incomeId = ''; UI.toast('Pay saved');
  });
  /* 0.69.0: one payment: did it arrive? Saved on the pay record (got[date]), so it syncs and counts once. */
  const pi = { form: $('#mnPiForm'), amount: $('#mnPiAmount'), date: $('#mnPiDate'), err: $('#mnPiError') };
  let piId = '', piDate = '';
  const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  function setGot(id, patch, msg) {
    const inc = Store.get('household', id); if (!inc) return;
    const prev = { ...(inc.got || {}) };
    Store.update('household', id, patch);
    UI.toast(msg, { action: { label: 'Undo', fn: () => Store.update('household', id, { got: prev }) } });
  }
  function openPay(id, date) {
    const inc = Store.get('household', id); if (!inc || inc.kind !== 'income' || !date) return;
    piId = id; piDate = date;
    const t = todayStr(), st = payState(inc, date, t);
    $('#mnPiTitle').textContent = inc.title;
    $('#mnPiInfo').textContent = `${formatPence(inc.pence)} expected ${date === t ? 'today' : `on ${niceDate(date)}`}.`;
    $('#mnPiState').textContent = st.state === 'in' ? (st.confirmed ? `Arrived ${shortD(st.on)}: ${formatPence(st.pence)}. It’s in what you have.` : 'Counted as arrived (it was in Hivora before you could confirm pay).')
      : st.state === 'missed' ? 'Marked as didn’t come: it isn’t in what you have or the forecast.'
      : `${st.state === 'late' ? 'Not confirmed yet' : 'Not arrived yet'}, so it isn’t in what you have. It’s only in the forecast.`;
    pi.amount.value = penceToInput(st.state === 'in' ? st.pence : inc.pence);
    pi.date.value = st.state === 'in' && st.on ? st.on : date <= t ? date : t;
    pi.date.max = t; pi.err.textContent = '';
    $('#mnPiUndo').hidden = !(inc.got && inc.got[date]);
    $('#mnPiMissed').hidden = st.state === 'missed';
    $('#mnPiSave').textContent = st.state === 'in' ? 'Save' : 'It arrived';
    Modal.open('m-payin', { focus: '#mnPiAmount' });
  }
  pi.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const inc = Store.get('household', piId); if (!inc) return;
    const pence = parseAmount(pi.amount.value), on = pi.date.value;
    if (pence === null || pence < 1) { pi.err.textContent = 'Enter the amount that arrived, like 86.45.'; pi.amount.focus(); return; }
    if (!on || on > todayStr()) { pi.err.textContent = 'Pick the day it arrived (today or earlier).'; return; }
    Modal.close('m-payin');
    setGot(piId, markGot(inc, piDate, pence, on, new Date().toISOString()), `${formatPence(pence)} added to what you have`);
    piId = '';
  });

  /* 0.72.0: What's in your bank? You type the balance; anything due by today that has already happened gets ticked first,
     so the balance and Hivora agree on what's in it (then nothing is counted twice). Stored as one private 'balance' record. */
  const bl = { form: $('#mnBalForm'), amount: $('#mnBalAmount'), over: $('#mnBalOver'), check: $('#mnBalCheck'), err: $('#mnBalError') };
  function openBalance() {
    const items = Store.state.household, t = todayStr(), amounts = inheritAmounts(Store.state.reminders, amountMap(items));
    const cur = bankBalance(items), list = balanceChecklist(items, Store.state.reminders, amounts, t, pay());
    { // 0.100.0 Joint account: say who sees this balance
      const c = Account.circle, jm = $('#mnBalJoint'), me = c && c.jointMoney && c.members.find((m) => m.me), other = c && c.members.find((m) => !m.me);
      if (jm) { jm.hidden = !(me && other); if (me && other) jm.textContent = me.shareMoney ? `Joint account: ${other.name || 'your partner'} sees this balance too.` : `Share a bank account with ${other.name || 'your partner'}? Turn on Joint account in Settings › Sharing so you both see the same figure.`; }
    }
    bl.amount.value = cur && cur.day === t ? penceToInput(Math.abs(cur.pence)) : ''; bl.over.checked = !!(cur && cur.day === t && cur.pence < 0); bl.err.textContent = '';
    const row = (kind, x) => `<label class="mn-bal__item"><input type="checkbox" data-bal="${kind}" data-id="${esc(x.id)}" data-date="${esc(x.date)}"><span><b>${esc(x.title)}</b> ${x.pence != null ? esc(formatPence(kind === 'pay' ? x.planned : x.pence)) : 'no amount'} · ${x.date === t ? 'today' : esc(shortD(x.date))}${kind === 'bill' && x.dd ? ' · direct debit' : ''}</span><small>${kind === 'pay' ? 'Arrived' : 'Gone out'}</small></label>`;
    bl.check.innerHTML = list.bills.length || list.pay.length
      ? `<div class="mn-bal__check"><p class="mn-bal__q">Before you save: tick anything here that’s already happened, so it isn’t counted again.</p>
         ${list.bills.length ? `<p class="mn-bal__h">Bills due by today, not ticked as paid</p>${list.bills.map((b) => row('bill', b)).join('')}` : ''}
         ${list.pay.length ? `<p class="mn-bal__h">Pay due by today, not confirmed</p>${list.pay.map((p) => row('pay', p)).join('')}` : ''}</div>` : '';
    $('#mnBalRemove').hidden = !cur;
    Modal.open('m-balance', { focus: '#mnBalAmount' });
  }
  bl.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = parseAmount(bl.amount.value);
    if (raw === null) { bl.err.textContent = 'Type the balance from your banking app, like 912.40.'; bl.amount.focus(); return; }
    const pence = bl.over.checked ? -raw : raw, t = todayStr();
    // 1. what's already happened: bills gone out → paid; pay arrived → confirmed (with no time, so it counts as in the balance)
    const billIds = [...bl.check.querySelectorAll('input[data-bal="bill"]:checked')].map((i) => i.dataset.id);
    for (const id of billIds) { const r = Store.get('reminders', id); if (r && !r.done) { Store.update('reminders', id, { done: true }); DM.fireComplete('reminders', Store.get('reminders', id)); } }
    for (const i of bl.check.querySelectorAll('input[data-bal="pay"]:checked')) { const inc = Store.get('household', i.dataset.id); if (inc) Store.update('household', inc.id, markGot(inc, i.dataset.date, inc.pence, i.dataset.date <= t ? i.dataset.date : t)); }
    // 2. the balance, one record (replaced each time)
    const items = Store.state.household, amounts = inheritAmounts(Store.state.reminders, amountMap(items));
    const rec = balanceRecord(pence, new Date().toISOString(), t, items, Store.state.reminders, amounts, pay());
    const old = items.filter((h) => h.kind === 'balance' && !h.ownerId);
    if (old.length) { Store.update('household', old[0].id, rec); old.slice(1).forEach((h) => Store.remove('household', h.id)); } else Store.add('household', rec);
    Modal.close('m-balance');
    UI.toast(`Bank balance saved: ${pence < 0 ? '-' : ''}${formatPence(Math.abs(pence))}`);
  });

  /* budget sheet */
  const bd = { amount: $('#mnBdAmount'), err: $('#mnBdError'), form: $('#mnBdForm') };
  bd.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const pence = parseAmount(bd.amount.value);
    if (pence === null || pence < 1) { bd.err.textContent = 'Enter a monthly budget like 200.'; bd.amount.focus(); return; }
    const cur = budgetMap(Store.state.household).get(budgetCat);
    if (cur) Store.update('household', cur.recId, { pence }); else Store.add('household', { kind: 'budget', title: budgetCat, text: '', pence });
    Modal.close('m-budget'); budgetCat = ''; UI.toast('Budget saved');
  });

  /* money month (payday) sheet: start day + end day (0.52.0) */
  const pdf = { form: $('#mnPdForm'), day: $('#mnPdDay'), end: $('#mnPdEnd'), hint: $('#mnPdHint') };
  pdf.day.innerHTML = Array.from({ length: 31 }, (_, i) => i + 1).map((d) => `<option value="${d}">${d === 1 ? '1st (the calendar month)' : `The ${ordinal(d)}`}</option>`).join('');
  pdf.end.innerHTML = `<option value="0">The day before the next payday</option>` + Array.from({ length: 31 }, (_, i) => i + 1).map((d) => `<option value="${d}">The ${ordinal(d)}</option>`).join('');
  const pdHint = () => {
    const cfg = payCfg({ day: pdf.day.value, end: pdf.end.value }), p = periodFor(periodKeyFor(todayStr(), cfg), cfg);
    const gap = cfg.end && p.to !== periodFor(shiftMonth(p.ym, 1), cfg).from && (() => { const n = periodFor(shiftMonth(p.ym, 1), cfg).from; const [y, m, d] = p.to.split('-').map(Number); const t = new Date(y, m - 1, d + 1); const nx = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; return nx < n ? { a: nx, b: n } : null; })();
    pdf.hint.textContent = (!isPayMonth(cfg) ? 'Each month runs from the 1st to the last day.' : `This money month: ${shortD(p.from)} to ${shortD(p.to)}. Only bills, pay and spending in those dates count.`)
      + (cfg.day > 28 ? ' In shorter months it starts on the last day.' : '')
      + (gap ? ` Bills from ${shortD(gap.a)} until payday won’t count in any month.` : '');
  };
  pdf.day.addEventListener('change', pdHint); pdf.end.addEventListener('change', pdHint);
  function setPayDay(d, end) {
    const patch = { payDay: cleanPayDay(d) }; if (end !== undefined) patch.payEnd = payCfg({ day: d, end }).end;
    writeP(DM, patch); setPref('payDayNudge', false);
    shownPayDay = payKey(); month = periodKeyFor(todayStr(), pay()); DM.views.renderAll();
  }
  pdf.form.addEventListener('submit', (e) => {
    e.preventDefault(); setPayDay(pdf.day.value, pdf.end.value); Modal.close('m-payday');
    UI.toast(payDay() === 1 && !pay().end ? 'Money month: calendar month' : `Money month starts on the ${ordinal(payDay())}`);
  });

  /* one pay month's own dates (0.52.0) */
  const pdt = { form: $('#mnPdtForm'), from: $('#mnPdtFrom'), to: $('#mnPdtTo'), err: $('#mnPdtError') };
  let datesFor = '';
  function saveDates(ym, val) {
    const all = { ...(pay().dates) };
    if (val) all[ym] = val; else delete all[ym];
    const keep = Object.keys(all).sort().slice(-12), dates = {}; keep.forEach((k) => { dates[k] = all[k]; });   // the 12 newest are plenty
    const stay = ym;                     // stay on the month being changed (the settings change re-renders first)
    writeP(DM, { payDates: dates });
    shownPayDay = payKey(); month = stay; DM.views.renderAll();
  }
  pdt.form.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = { from: pdt.from.value, to: pdt.to.value };
    if (!okDates(val)) { pdt.err.textContent = 'Pick a start and an end date, with the end after the start (at most about two months).'; return; }
    saveDates(datesFor, val); Modal.close('m-paydates'); UI.toast(`This pay month: ${shortD(val.from)} to ${shortD(val.to)}`);
  });
  /** Mark bills as paid (repeating ones roll on to the next payment), with Undo that also removes those new copies. */
  function markPaid(ids) {
    const before = new Set(Store.state.reminders.map((r) => r.id)), done = [];
    for (const id of ids) { const r = Store.get('reminders', id); if (r && !r.done) { Store.update('reminders', id, { done: true }); DM.fireComplete('reminders', Store.get('reminders', id)); done.push(r); } }
    if (!done.length) return;
    const added = Store.state.reminders.filter((r) => !before.has(r.id)).map((r) => r.id);
    UI.toast(done.length === 1 ? `${done[0].title} marked as paid` : `${done.length} bills marked as paid`, { action: { label: 'Undo', fn: () => {
      added.forEach((id) => { if (Store.get('reminders', id)) Store.remove('reminders', id); });
      done.forEach((r) => { if (Store.get('reminders', r.id)) Store.update('reminders', r.id, { done: false }); });
    } } });
  }

  /* 0.48.0: quick add. Money out = a bill with its amount in one go; Money in = pick a kind of pay, then the pay sheet. */
  const OUT_PICKS = [['Rent', 'monthly', false], ['Mortgage', 'monthly', true], ['Council tax', 'monthly', true], ['Energy', 'monthly', true], ['Water', 'monthly', true],
    ['Phone', 'monthly', true], ['Broadband', 'monthly', true], ['TV licence', 'monthly', true], ['Car insurance', 'yearly', false], ['Childcare', 'monthly', false],
    ['Netflix', 'monthly', false], ['Spotify', 'monthly', false], ['Gym', 'monthly', true]];
  const IN_PICKS = [['Wages', 'monthly'], ['Partner’s wages', 'monthly'], ['Universal Credit', 'monthly'], ['Child benefit', 'fourweekly'], ['Carer’s allowance', 'weekly'], ['Pension', 'monthly'], ['Something else', 'monthly']];
  const qa = { form: $('#mnAddForm'), name: $('#mnAddName'), amount: $('#mnAddAmount'), date: $('#mnAddDate'), repeat: $('#mnAddRepeat'), dd: $('#mnAddDd'), err: $('#mnAddError') };
  let openQuickAdd = () => {};
  if (qa.form) {
    $('#mnAddOutChips').innerHTML = OUT_PICKS.map(([n]) => `<button type="button" class="chip" data-action="mn-add-pick" data-name="${esc(n)}">${esc(n)}</button>`).join('');
    $('#mnAddInChips').innerHTML = IN_PICKS.map(([n, f]) => `<button type="button" class="chip" data-action="mn-add-pay" data-name="${esc(n)}" data-freq="${f}">${esc(n)}</button>`).join('');
    const dir = () => (qa.form.querySelector('input[name="mnAddDir"]:checked') || {}).value || 'out';
    const showDir = () => { const out = dir() === 'out'; $('#mnAddOut').hidden = !out; $('#mnAddIn').hidden = out; $('#mnAddActions').hidden = !out; qa.err.textContent = ''; };
    qa.form.querySelectorAll('input[name="mnAddDir"]').forEach((i) => i.addEventListener('change', showDir));
    openQuickAdd = (d = 'out') => {
      qa.form.reset(); qa.date.value = todayStr(); qa.err.textContent = ''; $('#mnAddBc').value = 'bills';
      qa.form.querySelector(`input[name="mnAddDir"][value="${d === 'in' ? 'in' : 'out'}"]`).checked = true; showDir();
      qa.form.querySelectorAll('.mn-add__chips .chip').forEach((c) => c.classList.remove('is-on'));
      const c = Account.circle, other = ((c && c.members) || []).find((m) => !m.me), can = !!(c && c.eventsBills);
      $('#mnAddShareRow').hidden = !can; if (can) $('#mnAddShareText').textContent = `Share with ${(other && other.name) || 'your partner'}`;
      Modal.open('m-mnadd', { focus: d === 'in' ? null : '#mnAddName' });
    };
    qa.form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (dir() !== 'out') return;
      const title = (qa.name.value || '').replace(/\s+/g, ' ').trim().slice(0, 80), pence = qa.amount.value.trim() ? parseAmount(qa.amount.value) : null;
      if (!title) { qa.err.textContent = 'Say what it is, like Council tax.'; qa.name.focus(); return; }
      if (qa.amount.value.trim() && pence === null) { qa.err.textContent = 'Enter an amount like 45 or 45.50.'; qa.amount.focus(); return; }
      if (!qa.date.value) { qa.err.textContent = 'Pick the next date it’s due.'; return; }
      const c = Account.circle, share = !$('#mnAddShareRow').hidden && $('#mnAddShare').checked && c && c.eventsBills;
      const bill = Store.add('reminders', { title, kind: 'bill', category: 'bills', repeat: qa.repeat.value, important: false, date: qa.date.value, time: '', note: '', location: '', organisation: '', building: '', phone: '', parking: '', done: false, ...(share ? { circleId: c.id } : {}) });
      if (bill && pence !== null) Store.add('household', { kind: 'amount', title: bill.id, text: '', pence, dd: qa.dd.checked, bc: cleanBillCat($('#mnAddBc').value) });
      Modal.close('m-mnadd');
      UI.toast(pence === null ? `${title} added. Add its amount in Expenses › Bills` : `${title} added`);
      autoPay();
    });
  }

  /* 0.48.0: bills paid by direct debit tick themselves on (or after) their due date. A partner's bill ticks on their phone. */
  const isTheirs = (r) => { const me = ((Account.circle && Account.circle.members) || []).find((m) => m.me); return !!(r.ownerId && me && r.ownerId !== me.id); };
  function autoPay() {
    const amounts = inheritAmounts(Store.state.reminders, amountMap(Store.state.household));
    const ids = directDebitsDue(Store.state.reminders, amounts, todayStr(), isTheirs);   // a partner's bill: the day after it's due (their phone goes first)
    if (!ids.length) return;
    const names = [];
    for (const id of ids) { const r = Store.get('reminders', id); if (r && !r.done) { Store.update('reminders', id, { done: true }); DM.fireComplete('reminders', Store.get('reminders', id)); names.push(r.title); } }
    if (names.length) UI.toast(names.length === 1 ? `${names[0]} went out by direct debit, marked as paid` : `${names.length} direct debits marked as paid`);
  }
  setTimeout(autoPay, 2500);                                                         // after the saved data and the first sync are in
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(autoPay, 1500); });
  setInterval(() => { if (document.visibilityState === 'visible') autoPay(); }, 30 * 60 * 1000);

  DM.registerActions({
    'mn-paid': (el) => {
      const li = el.closest('[data-id]'); if (!li) return; const r = Store.get('reminders', li.dataset.id); if (!r) return;
      if (r.done) { Store.update('reminders', r.id, { done: false }); UI.toast(`${r.title} marked as not paid`); } else markPaid([r.id]);
    },
    'mn-paid-all': () => { const p = periodFor(month, pay()), t = todayStr(); markPaid(Store.state.reminders.filter((r) => r.kind === 'bill' && !r.done && r.date >= p.from && r.date <= p.to && r.date < t).map((b) => b.id)); },
    'mn-payday': () => { pdf.day.value = String(payDay()); pdf.end.value = String(pay().end); pdHint(); Modal.open('m-payday', { focus: '#mnPdDay' }); },
    'mn-dates': () => { const p = periodFor(month, pay()); datesFor = month; pdt.from.value = p.from; pdt.to.value = p.to; pdt.err.textContent = ''; $('#mnPdtReset').hidden = !p.own; Modal.open('m-paydates', { focus: '#mnPdtFrom' }); },
    'mn-dates-reset': () => { saveDates(datesFor, null); Modal.close('m-paydates'); UI.toast('Back to the usual dates'); },
    'mn-payday-use': (el) => { setPayDay(el.dataset.day); UI.toast(`Money month starts on the ${ordinal(payDay())}`); },
    'mn-payday-later': () => { setPref('payDayNudge', false); DM.views.renderAll(); },
    'mn-tab': (el) => {
      const t = el.dataset.tab;
      tab = t === 'expenses' ? expDefault() : ['overview', 'income', ...EXP].includes(t) ? t : 'overview';
      if (EXP.includes(t)) { setPref('mnExpView', t); if (t !== 'tx') txCat = ''; }
      DM.views.renderAll();
    },
    /* 0.66.0: tap a slice (or its legend entry) to show it in the middle; tap again to go back to the total */
    'mn-slice': (el) => { sliceCat = sliceCat === el.dataset.cat ? '' : el.dataset.cat; DM.views.renderAll(); },
    /* a category row (or "See … transactions") opens Transactions for that category; data-cat="" shows them all again */
    'mn-cat-open': (el) => { const li = el.closest('[data-cat]'); txCat = li ? li.dataset.cat : ''; tab = 'tx'; DM.views.renderAll(); window.scrollTo(0, 0); },
    'mn-tx-bill': (el) => { const li = el.closest('[data-id]'); if (li && DM.views.openReminderSheet) DM.views.openReminderSheet(li.dataset.id); },
    /* 0.72.0: bank balance */
    'mn-bal-open': () => openBalance(),
    'mn-bal-remove': () => { const old = Store.state.household.filter((h) => h.kind === 'balance' && !h.ownerId); old.forEach((h) => Store.remove('household', h.id)); Modal.close('m-balance'); UI.toast('Back to working it out from your pay and bills'); },
    /* 0.69.0: did it arrive? */
    'mn-pay-open': (el) => { const li = el.closest('[data-id]'); if (li) openPay(li.dataset.id, li.dataset.date); },
    'mn-pay-got': (el) => {
      const c = el.closest('[data-id]'), inc = c && Store.get('household', c.dataset.id); if (!inc) return;
      const d = c.dataset.date, t = todayStr();
      setGot(inc.id, markGot(inc, d, inc.pence, d <= t ? d : t, new Date().toISOString()), `${formatPence(inc.pence)} added to what you have`);
    },
    'mn-pay-later': (el) => {
      const c = el.closest('[data-id]'); if (!c) return;
      const t = todayStr(), cur = getPref('payAskLater') || {}, next = {};
      for (const k of Object.keys(cur)) if (cur[k] > t) next[k] = cur[k];             // drop old ones
      next[`${c.dataset.id}|${c.dataset.date}`] = tomorrow();
      setPref('payAskLater', next); DM.views.renderAll();
      UI.toast('OK, Hivora will ask again tomorrow');
    },
    'mn-pay-missed': () => {
      const inc = Store.get('household', piId); if (!inc) return;
      Modal.close('m-payin'); setGot(piId, markGot(inc, piDate, 0), `${inc.title}: marked as didn’t come`); piId = '';
    },
    'mn-pay-undo': () => {
      const inc = Store.get('household', piId); if (!inc) return;
      Modal.close('m-payin'); setGot(piId, unmarkGot(inc, piDate), `${inc.title} is expected again`); piId = '';
    },
    'mn-pay-edit': () => { const id = piId; Modal.close('m-payin'); piId = ''; setTimeout(() => openIncome(id), 60); },
    'mn-income-new': () => openIncome(''),
    'mn-income-edit': (el) => { const li = el.closest('[data-id]'); if (li) openIncome(li.dataset.id); },
    'mn-income-delete': () => {
      if (!incomeId) return;
      const r = Store.remove('household', incomeId); Modal.close('m-income'); incomeId = '';
      if (r) UI.toast('Pay removed', { action: { label: 'Undo', fn: () => Store.restore('household', r.item, r.index) } });
    },
    'mn-month': (el) => { month = shiftMonth(month, Number(el.dataset.n) || 0); sliceCat = ''; DM.views.renderAll(); },
    'mn-spend-new': () => openSpend(''),
    /* 0.75.0: after the shop, log what you paid for the ticked items. 0.96.0: free, like all spending logging */
    'mn-spend-shop': () => {
      const t = trolley(Store.state.shopping); if (!t.count) { UI.toast('Tick off what you bought first'); return; }
      const go = () => openSpend('', t);
      if (Modal.isOpen('m-shopping')) { Modal.close('m-shopping'); setTimeout(go, 260); } else go();
    },
    'mn-spend-edit': (el) => { const li = el.closest('[data-id]'); if (li) openSpend(li.dataset.id); },
    'mn-spend-delete': () => {
      if (!spendId) return;
      const r = Store.remove('household', spendId); Modal.close('m-spend'); spendId = '';
      if (r) UI.toast('Spending deleted', { action: { label: 'Undo', fn: () => Store.restore('household', r.item, r.index) } });
    },
    'mn-budget': (el) => {
      const li = el.closest('[data-cat]'); if (!li) return; budgetCat = li.dataset.cat;
      const cur = budgetMap(Store.state.household).get(budgetCat);
      $('#mnBdTitle').textContent = `${catLabel(budgetCat)} budget`; bd.amount.value = cur ? penceToInput(cur.pence) : ''; bd.err.textContent = ''; $('#mnBdClear').hidden = !cur;
      Modal.open('m-budget', { focus: '#mnBdAmount' });
    },
    'mn-budget-clear': () => {
      const cur = budgetCat && budgetMap(Store.state.household).get(budgetCat);
      if (cur) Store.remove('household', cur.recId);
      Modal.close('m-budget'); budgetCat = ''; UI.toast('Budget removed');
    },
    'mn-help': () => Modal.open('m-mnhelp'),
    'mn-setup-skip': () => { setPref('mnSetupPayday', true); DM.views.renderAll(); },
    'mn-add': (el) => openQuickAdd((el && el.dataset && el.dataset.dir) || 'out'),
    'mn-add-pick': (el) => {
      const p = OUT_PICKS.find(([n]) => n === el.dataset.name); if (!p) return;
      qa.name.value = p[0]; qa.repeat.value = p[1]; qa.dd.checked = p[2]; $('#mnAddBc').value = PICK_CAT[p[0]] || 'bills';
      qa.form.querySelectorAll('#mnAddOutChips .chip').forEach((c) => c.classList.toggle('is-on', c === el));
      qa.amount.focus();
    },
    'mn-add-pay': (el) => {
      Modal.close('m-mnadd');
      setTimeout(() => {
        openIncome('');
        if (el.dataset.name !== 'Something else') ic.name.value = el.dataset.name;
        ic.freq.value = el.dataset.freq || 'monthly';
        if (el.dataset.name !== 'Something else') ic.amount.focus();
      }, 60);
    },
    'mn-new': () => {
      const typed = Modal.isOpen('m-mnadd') ? (qa.name.value || '').trim() : '';
      if (Modal.isOpen('m-mnadd')) Modal.close('m-mnadd');
      DM.views.openReminderSheet();
      if (typed) { const t = document.getElementById('reminderTitle'); if (t) t.value = typed; }
      const r = document.querySelector('#reminderForm input[name="kind"][value="bill"]');
      if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
    },
    'mn-amount': (el) => { const li = el.closest('[data-id]'); if (!li) return; DM.views.openReminderSheet(li.dataset.id); setTimeout(() => { const a = $('#reminderAmount'); if (a) a.focus(); }, 80); },
  });
}
