// Money audit (0.67.0): the brief's scenarios, cross-screen reconciliation and date boundaries, run against the real engine
// (app/js/money-logic.js). Test data only, never anyone's real records.   Run: node tests/money_scenarios_test.mjs
import * as M from '../app/js/money-logic.js';
import { moneyFigure } from '../app/js/today-logic.js';
import { encode, decode, normalise } from '../app/js/household-logic.js';
import { toRow, fromRow } from '../app/js/mapping.js';
let pass = 0, fail = 0; const ok = (n, c, d = '') => { c ? pass++ : fail++; if (!c || process.env.VERBOSE) console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  <- ' + d}`); };
const J = JSON.stringify;
const T = '2026-12-15', CA = '2026-11-20T10:00:00Z';
const bill = (id, title, date, o = {}) => ({ id, kind: 'bill', title, date, repeat: '', done: false, createdAt: CA, ...o });
const amt = (bid, pence, o = {}) => ({ id: `a-${bid}`, kind: 'amount', title: bid, pence, ...o });
const pay = (id, pence, date, o = {}) => ({ id, kind: 'income', title: id, pence, freq: 'once', date, createdAt: CA, ...o });
const bud = (cat, pence) => ({ id: `b-${cat}`, kind: 'budget', title: cat, pence });
const spend = (id, cat, pence, date, o = {}) => ({ id, kind: 'spend', title: id, cat, pence, date, ...o });
/** Every screen's figures for the month `today` is in. */
function all(items, rem, { today = T, pd = 1, premium = true } = {}) {
  const a = M.inheritAmounts(rem, M.amountMap(items)), ym = M.periodKeyFor(today, pd);
  // 0.96.0 (spec change, decision 2): logging spending is free, so every screen counts it; `premium` only adds budgets.
  const o = M.monthOverview(items, rem, a, ym, true, pd, today), b = M.budgetSummary(items, rem, a, ym, pd, today);
  return { a, ym, o, b, sp: premium ? M.spareAfterBudget(o, b) : null, st: M.safeToSpend(items, rem, a, today, pd, true), ms: M.monthSummary(rem, a, today, pd, ym),
    tl: M.moneyTimeline(items, rem, a, ym, pd, today, true), d: M.displayFigures(items, rem, a, today, pd, premium), h: M.moneyHeadline(items, rem, a, today, pd, premium),
    tx: M.monthTransactions(b), br: M.spendBreakdown(b) };
}
const row = (b, cat) => b.rows.find((r) => r.cat === cat);

/* ---------- Scenario A: basic household budget ---------- */
{
  const rem = [bill('rent', 'Rent', '2026-12-03'), bill('elec', 'Electricity', '2026-12-20'), bill('net', 'Internet', '2026-12-22')];
  const items = [pay('wage', 200000, '2026-12-01'), amt('rent', 60000), amt('elec', 10000), amt('net', 3000), bud('food', 30000), bud('transport', 10000), bud('kids', 10000), bud('fun', 7000)];
  const x = all(items, rem);
  ok('A: total bills £730', x.o.bills === 73000, x.o.bills);
  ok('A: bills + the other budgets = £1,300 (the brief says £1,400, but 730 + 570 = 1,300)', x.o.bills + x.b.totalLimit === 130000, x.o.bills + x.b.totalLimit);
  ok('A: unallocated (Spare after budget) = £2,000 − £1,300 = £700', x.sp && x.sp.pence === 70000, J(x.sp));
  ok('A: budgets aren’t spending (Spending £0, Left £1,270)', x.o.spending === 0 && x.o.left === 127000);
  // the same plan with a £730 Bills budget too: bills must not be taken off twice
  const y = all([...items, bud('bills', 73000)], rem);
  ok('A: a Bills budget equal to the bills changes nothing (no double count)', y.sp.pence === 70000 && y.b.totalLimit === 130000 && row(y.b, 'bills').free === 0, J(y.sp));
  const z = all([...items, bud('bills', 80000)], rem);
  ok('A: a Bills budget above the bills reserves only the gap (£70)', z.sp.pence === 63000, z.sp.pence);
  // 0.69.0 (spec change): the Today card leads with money you have (+ the projection); spare stays the same everywhere.
  ok('A: kitchen display keeps the same spare; the Today card leads with what you have now', x.d.spare === 70000 && x.h.spare.pence === 70000 && moneyFigure(items, rem, T, 1, true) === `You have £2,000.00 now · ${M.formatPence(x.st.projected)} by ${x.st.by === 'month' ? 'month end' : 'payday'}`, moneyFigure(items, rem, T, 1, true));
}
/* ---------- B and C: within budget, over budget ---------- */
{
  const items = [pay('wage', 200000, '2026-12-01'), bud('food', 30000), spend('s1', 'food', 12500, '2026-12-05'), bud('transport', 10000), spend('s2', 'transport', 12500, '2026-12-06')];
  const x = all(items, []);
  const f = row(x.b, 'food'), t = row(x.b, 'transport');
  ok('B: food £300, spent £125 → £175 left', f.free === 17500 && f.left === 17500, J(f));
  ok('B: percentage used 41.67%', f.pctUsed === 41.67, f.pctUsed);
  ok('C: transport £100, spent £125 → −£25, not hidden', t.free === -2500 && t.left === -2500, J(t));
  ok('C: marked over budget, percentage 125 (not capped)', t.state === 'over' && t.pctUsed === 125 && t.pct === 100, J({ s: t.state, u: t.pctUsed, bar: t.pct }));
  ok('C: an overspend reserves nothing more (toCome counts only food’s £175)', x.b.toCome === 17500 && x.sp.pence === 200000 - 25000 - 17500, J({ toCome: x.b.toCome, spare: x.sp.pence }));
  ok('C: no daily allowance when over', t.perDay === 0);
}
/* ---------- D: paid bill ---------- */
{
  const items = [pay('wage', 150000, '2026-12-01'), amt('rent', 60000)];
  const paid = all(items, [bill('rent', 'Rent', '2026-12-03', { done: true })]), unpaid = all(items, [bill('rent', 'Rent', '2026-12-03')]);
  ok('D: paid rent counts once: Bills £600, Left £900', paid.o.bills === 60000 && paid.o.left === 90000);
  ok('D: nothing outstanding once paid (Bills tab, Transactions)', paid.ms.toPay === 0 && paid.ms.paid === 60000 && paid.tx.dueTotal === 0 && paid.tx.total === 60000);
  ok('D: unpaid: £600 to pay, nothing paid', unpaid.ms.toPay === 60000 && unpaid.ms.paid === 0 && unpaid.tx.dueTotal === 60000);
  ok('D: ticking it paid doesn’t change Left or Safe to spend (never taken off twice)', paid.o.left === unpaid.o.left && paid.st.safe === unpaid.st.safe && paid.st.safe === 90000);
}
/* ---------- E: expected income ---------- */
{
  const items = [pay('wage', 150000, '2026-12-01'), pay('bonus', 50000, '2026-12-20')];
  const x = all(items, []);
  ok('E: £500 due on the 20th is in the month’s Money in (forecast)', x.o.incomeTotal === 200000);
  ok('E: …but shown as still to come, not received', x.o.incomeIn === 150000 && x.o.incomeToCome === 50000 && x.o.incomeToComeCount === 1);
  ok('E: Safe to spend uses only pay that has come in', x.st.moneyIn === 150000 && x.st.safe === 150000);
  const after = all(items, [], { today: '2026-12-20' });
  // 0.69.0 (spec change): a date arriving isn't money arriving.
  ok('E: on the day it’s due it is still expected, not in, until confirmed', after.o.incomeIn === 150000 && after.st.moneyIn === 150000 && after.st.expected === 50000 && after.st.have === 150000, J(after.st.expected));
  const conf = all(items.map((i) => (i.id === 'bonus' ? { ...i, ...M.markGot(i, '2026-12-20', 50000, '2026-12-20') } : i)), [], { today: '2026-12-20' });
  ok('E: once confirmed it counts as in', conf.o.incomeIn === 200000 && conf.st.moneyIn === 200000 && conf.st.expected === 0);
  const y = all([...items, bud('food', 10000)], []);
  ok('E: Spare after budget says how much of it is pay still to come', y.sp.payToCome === 50000);
}
/* ---------- F: spending vs allocation ---------- */
{
  const x = all([pay('wage', 200000, '2026-12-01'), bud('food', 20000), spend('s', 'food', 5000, '2026-12-10')], []);
  ok('F: spending +£50, food £150 left, the £200 budget isn’t an expense', x.o.spending === 5000 && row(x.b, 'food').free === 15000 && x.o.left === 195000);
  ok('F: spare = £1,950 − £150 still to spend = £1,800', x.sp.pence === 180000);
}
/* ---------- G: refunds (not supported yet: amounts can't be negative) ---------- */
ok('G: refunds aren’t supported yet: a negative amount is refused, never counted as income', M.parseAmount('-20') === null && M.parseAmount('20') === 2000);
/* ---------- H, I, J: edit, delete, duplicates ---------- */
{
  const base = [pay('wage', 100000, '2026-12-01'), bud('food', 10000)];
  const before = all([...base, spend('s', 'food', 4000, '2026-12-05', { updatedAt: '2026-12-05T10:00:00Z' })], []);
  const after = all([...base, spend('s', 'food', 2500, '2026-12-05', { updatedAt: '2026-12-06T10:00:00Z' })], []);
  ok('H: editing £40 → £25: spending −£15, food left +£15', before.o.spending - after.o.spending === 1500 && row(after.b, 'food').free - row(before.b, 'food').free === 1500);
  const both = all([...base, spend('s', 'food', 4000, '2026-12-05', { updatedAt: '2026-12-05T10:00:00Z' }), spend('s', 'food', 2500, '2026-12-05', { updatedAt: '2026-12-06T10:00:00Z' })], []);
  ok('H: old and new copy of the same record: only the newest counts', both.o.spending === 2500 && both.b.totalSpent === 2500 && both.tx.items.length === 1, both.o.spending);
  const del = all(base, []);
  ok('I: deleting a £40 spend: spending −£40, food left +£40, totals reconcile', before.o.spending - del.o.spending === 4000 && row(del.b, 'food').free === 10000 && del.b.totalSpent === 0);
  const s = spend('d', 'food', 3000, '2026-12-05'), w = pay('wage', 100000, '2026-12-01'), r = bill('rent', 'Rent', '2026-12-09'), a = amt('rent', 50000);
  const dup = all([w, w, w, s, s, a, a], [r, r]);
  ok('J: the same records saved/synced three times count once (pay, spending, bills)', dup.o.incomeTotal === 100000 && dup.o.spending === 3000 && dup.o.bills === 50000 && dup.o.billCount === 1, J({ in: dup.o.incomeTotal, sp: dup.o.spending, b: dup.o.bills, n: dup.o.billCount }));
}
/* ---------- partner's bills (bug found in the audit) ---------- */
{
  const e1 = bill('e1', 'EDF', '2026-11-20', { repeat: 'monthly', done: true }), e2 = bill('e2', 'EDF', '2026-12-20', { repeat: 'monthly' });
  const s1 = bill('s1', 'EDF', '2026-12-21', { repeat: 'monthly', ownerId: 'sonya', circleId: 'c' });
  const items = [amt('e1', 20271)];
  M.setMoneyOwner('luke');
  let a = M.inheritAmounts([e1, e2, s1], M.amountMap(items));
  ok('partner: Sonya’s EDF doesn’t borrow your EDF amount', a.has('e2') && !a.has('s1'), J([...a.keys()]));
  const x = all(items, [e1, e2, s1]);
  ok('partner: EDF counted once in December (her copy shows as "no amount")', x.o.bills === 20271 && x.o.billsMissing === 1, J({ b: x.o.bills, miss: x.o.billsMissing }));
  const jan = M.billsInRange([e1, e2, s1], '2027-01-01', '2027-01-31').map((y) => `${y.bill.id}@${y.date}`).sort().join();
  ok('partner: both repeat on into January as separate bills', jan === 'e2@2027-01-20,s1@2027-01-21', jan);
  const mine = bill('m2', 'EDF', '2026-12-20', { repeat: 'monthly', ownerId: 'luke', circleId: 'c' });   // your own bill, shared later
  ok('partner: your own bill still copies its amount after you share it', M.inheritAmounts([e1, mine], M.amountMap(items)).has('m2'));
  M.setMoneyOwner(() => 'luke');
  ok('partner: owner can be given as a function', !M.inheritAmounts([e1, e2, s1], M.amountMap(items)).has('s1'));
  M.setMoneyOwner('');
  ok('partner: account not known yet: works as before (nothing lost while signing in)', M.inheritAmounts([e1, e2, s1], M.amountMap(items)).has('s1'));
}
/* ---------- 0.68.0 release audit: budgets vs bills that have no budget ---------- */
{
  const base = [pay('wage', 200000, '2026-12-01'), amt('rent', 60000, { bc: 'home' }), bud('food', 30000)];
  const rem = [bill('rent', 'Rent', '2026-12-03', { done: true })];
  const x = all([...base, spend('s', 'food', 12500, '2026-12-05')], rem);
  ok('audit M1: rent with no budget is not "over budget": budgets have £175 left', x.b.budgetedFree === 17500 && x.b.overCount === 0 && x.b.free < 0, J({ bf: x.b.budgetedFree, all: x.b.free }));
  ok('audit M1: …and the £600 rent sits in a category with no budget', x.b.unbudgeted === 60000 && x.b.unbudgetedBills === 60000, J({ u: x.b.unbudgeted, ub: x.b.unbudgetedBills }));
  const on = all(base, rem);
  ok('audit M2: on budget = on plan (plan takes off rent outside a budget too)', on.sp.planned === 200000 - 30000 - 60000 && on.sp.pence === on.sp.planned, J(on.sp));
  const over = all([...base, spend('s', 'food', 35000, '2026-12-05')], rem);
  ok('audit M2: overspending food by £50 shows £50 below plan', over.sp.planned - over.sp.pence === 5000, over.sp.planned - over.sp.pence);
  const extra = all([...base, spend('o', 'other', 2000, '2026-12-05')], rem);
  ok('audit M2: £20 spent where there is no budget shows £20 below plan', extra.sp.planned - extra.sp.pence === 2000);
  ok('audit M2: kitchen display plan (in − budget) = phone plan', on.d.in - on.d.budget === on.sp.planned && over.d.in - over.d.budget === over.sp.planned);
  const sample = all([pay('w', 185000, '2026-12-14'), pay('c', 32160, '2026-12-25'), amt('r', 69500, { bc: 'home' }), amt('n', 1099, { bc: 'fun' }), bud('food', 45000), bud('fun', 8000)],
    [bill('r', 'Rent', '2026-12-14', { done: true }), bill('n', 'Netflix', '2026-12-17')]);
  ok('audit M2: a bill inside a budget (Netflix in Fun) is not counted again in the plan', sample.sp.billsOutside === 69500 && sample.sp.planned === 217160 - 53000 - 69500, J(sample.sp));
}
/* ---------- 0.69.0: money you actually have vs money that's expected (Luke's brief, 15 Dec) ----------
   Wages £1,500 on the 1st; Carer's allowance £86.45 every week (4, 11, 18, 25 Dec); rent £600 paid on the 3rd; energy £100
   due on the 20th; £50 of shopping logged. Pay dated before 16 Dec counts as arrived (it was in Hivora before the check). */
{
  const T2 = '2026-12-17', CA = { id: 'ca', kind: 'income', title: 'Carer’s allowance', pence: 8645, freq: 'weekly', date: '2026-12-04', createdAt: '2026-11-20T10:00:00Z' };
  const base = [pay('wage', 150000, '2026-12-01', { freq: 'monthly' }), CA, amt('rent', 60000), amt('edf', 10000, { dd: true }), spend('s', 'food', 5000, '2026-12-05')];
  const rem = [bill('rent', 'Rent', '2026-12-03', { done: true }), bill('edf', 'Energy', '2026-12-20')];
  const at = (items, today) => all(items, rem, { today });
  const fc = (x, today) => M.moneyForecast(x.tl, x.st, today);
  const withCa = (patch) => base.map((i) => (i.id === 'ca' ? { ...i, ...patch } : i));
  const x = at(base, T2);
  // 1. expected Carer's allowance doesn't increase actual money
  ok('R1: expected Carer’s allowance isn’t in money you have (£1,672.90 in − £600 rent − £50 = £1,022.90)', x.st.moneyIn === 167290 && x.st.have === 102290, J({ in: x.st.moneyIn, have: x.st.have }));
  ok('R1: …it is listed as expected instead (18 + 25 Dec, £172.90)', x.st.expected === 17290 && x.st.expectedList.map((p) => p.date).join() === '2026-12-18,2026-12-25' && x.st.expectedList.every((p) => p.state === 'expected'));
  ok('R1: the headline is what you have, not what you have + expected', x.h.kind === 'have' && x.h.pence === 102290 && x.h.expected === 17290);
  // 2 + 3 + 8. timeline: expected pay on its date, the projection moves on that date, bills come off on their dates
  const f = fc(x, T2), r18 = f.rows.find((r) => r.type === 'in' && r.date === '2026-12-18'), r20 = f.rows.find((r) => r.type === 'out' && r.date === '2026-12-20'), r25 = f.rows.find((r) => r.type === 'in' && r.date === '2026-12-25');
  ok('R2: expected pay appears in the timeline, marked expected', !!r18 && r18.state === 'expected' && r18.forecast && r25.state === 'expected');
  ok('R3: the forecast starts from money you have and goes up by £86.45 on the 18th (£1,109.35)', f.start === 102290 && r18.balance === 102290 + 8645, J(r18 && r18.balance));
  ok('R8: energy comes off on the 20th (£1,009.35), the 25th adds £86.45 (£1,095.80)', r20.balance === 102290 + 8645 - 10000 && r25.balance === r20.balance + 8645);
  ok('R3: the forecast ends on Projected (= have + expected − bills still to pay)', f.end === x.st.projected && x.st.projected === 102290 + 17290 - 10000, J({ end: f.end, p: x.st.projected }));
  ok('R3: rows that have happened fold into Earlier; nothing before today is a forecast', f.rows.filter((r) => r.past).every((r) => r.balance === null) && f.rows.filter((r) => !r.past && r.date < T2).length === 0);
  // 4. confirming adds it exactly once
  const got = withCa(M.markGot(CA, '2026-12-18', 8645, '2026-12-18')), y = at(got, '2026-12-18');
  ok('R4: confirmed on the 18th: money you have goes up by £86.45', y.st.have === 102290 + 8645 && y.st.expected === 8645, J({ have: y.st.have, e: y.st.expected }));
  const twice = withCa(M.markGot({ ...CA, ...M.markGot(CA, '2026-12-18', 8645) }, '2026-12-18', 8645));
  ok('R4: confirming the same payment twice still counts it once', at(twice, '2026-12-18').st.have === y.st.have && Object.keys(twice.find((i) => i.id === 'ca').got).length === 1);
  ok('R4: …and the forecast doesn’t add it again (same Projected as before confirming)', y.st.projected === x.st.projected && fc(y, '2026-12-18').end === x.st.projected);
  // 5. late: date passed, not confirmed
  const late = at(base, '2026-12-19');
  ok('R5: a day late and not confirmed: not in money you have, shown as late', late.st.have === 102290 && late.st.lateCount === 1 && late.st.expectedList[0].state === 'late');
  ok('R5: the late payment asks "Did it arrive?"', M.payToConfirm(base, '2026-12-19').map((p) => p.date).join() === '2026-12-18' && M.payToConfirm(base, '2026-12-18').map((p) => p.date).join() === '2026-12-18' && !M.payToConfirm(base, T2).length);
  ok('R5: the forecast still expects it (late rows stay on the list)', fc(late, '2026-12-19').rows.some((r) => r.date === '2026-12-18' && r.state === 'late' && !r.past) && late.st.projected === x.st.projected);
  // early, different amount, didn't come, undo
  const early = at(withCa(M.markGot(CA, '2026-12-18', 8645, '2026-12-17')), T2);
  ok('R4: arrived a day early: counts now', early.st.have === 102290 + 8645 && early.st.expected === 8645);
  const less = at(withCa(M.markGot(CA, '2026-12-18', 8000, '2026-12-18')), '2026-12-18');
  ok('R4: a different amount (£80): that amount counts, in money you have and the forecast', less.st.have === 102290 + 8000 && less.st.projected === x.st.projected - 645 && less.o.incomeTotal === x.o.incomeTotal - 645);
  const miss = at(withCa(M.markGot(CA, '2026-12-18', 0)), '2026-12-19');
  ok('R5: marked "didn’t come": out of expected and the forecast, never in money you have', miss.st.have === 102290 && miss.st.expected === 8645 && miss.st.projected === x.st.projected - 8645 && !M.payToConfirm(withCa(M.markGot(CA, '2026-12-18', 0)), '2026-12-19').length);
  ok('R4: undo puts it back to expected', at(withCa(M.unmarkGot({ ...CA, ...M.markGot(CA, '2026-12-18', 8645) }, '2026-12-18')), '2026-12-18').st.have === 102290);
  // 6 + 7. edit / delete the expected pay
  // (the app saves an edit as { ...new fields, ...keepHistory(old pay, today, first day of this money month) })
  const edited = at(withCa({ pence: 9000, ...M.keepHistory(CA, T2, '2026-12-01') }), T2);
  ok('R6: editing the amount to £90 recalculates expected and the forecast (18 + 25 Dec: +£3.55 each)', edited.st.expected === 18000 && fc(edited, T2).rows.find((r) => r.date === '2026-12-18' && r.type === 'in').balance === edited.st.have + 9000, J({ e: edited.st.expected }));
  ok('R6: …this month’s payments follow the edit (fixing a typo works), the forecast moves by +£14.20 in all', edited.st.moneyIn === x.st.moneyIn + 710 && edited.st.projected === x.st.projected + 1420);
  const novEd = M.monthOverview(withCa({ pence: 9000, ...M.keepHistory(CA, T2, '2026-12-01') }), rem, x.a, '2026-11', true, 1, T2);
  ok('R6: …but last month keeps the amounts that came in (a pay rise doesn’t rewrite history)', novEd.incomeTotal === 150000 + 8645 * 2 && M.monthOverview(withCa({ pence: 9000 }), rem, x.a, '2026-11', true, 1, T2).incomeTotal === 150000 + 9000 * 2);
  const gone = at(base.filter((i) => i.id !== 'ca'), T2);
  ok('R7: deleting the expected pay removes it from the forecast', gone.st.expected === 0 && gone.st.projected === gone.st.safe && !fc(gone, T2).rows.some((r) => r.type === 'in' && r.date > T2));
  // 9. budgets don't treat expected pay as received
  const bx = at([...base, bud('food', 30000)], T2);
  ok('R9: with a budget: money you have and expected don’t change; Spare names the pay still to come', bx.st.have === x.st.have && bx.st.expected === x.st.expected && bx.sp.payToCome === 17290 && bx.o.incomeIn === 167290);
  // 10. actual and projected never mixed
  ok('R10: in + expected = the month’s pay; have, safe, projected all different and consistent', x.o.incomeIn + x.o.incomeToCome === x.o.incomeTotal && x.st.safe === x.st.have - x.st.billsDue && x.st.projected === x.st.safe + x.st.expected && x.d.left === x.st.have && x.d.projected === x.st.projected && x.d.in - x.d.bills - x.d.spending === x.d.left);
  // 11. sync: the receipt round-trips through the cloud row once, and a pay listed twice counts once
  const H = await import('../app/js/household-logic.js');
  const rec = { ...CA, ...M.markGot(CA, '2026-12-18', 8000, '2026-12-19') }, back = H.normalise({ kind: 'income', title: rec.title, ...H.decode('income', H.encode(rec)) });
  ok('R11: the receipt survives a save to the cloud and back (amount + day)', J(back.got) === J({ '2026-12-18': { p: 8000, d: '2026-12-19' } }) && back.pence === 8645 && back.date === '2026-12-04');
  ok('R11: the same pay pulled twice is counted once', at([...got, got.find((i) => i.id === 'ca')], '2026-12-18').st.have === y.st.have);
  let many = { ...CA }; for (let i = 0; i < 14; i++) { const d = M.incomeInRange([CA], '2026-12-04', '2027-04-30')[i].date; many = { ...many, ...M.markGot(many, d, 8645) }; }
  const enc = H.encode(many), dec = H.decode('income', enc);
  ok('R11: a long history stays under the 500-character limit and older receipts are kept as "settled"', enc.length <= 500 && Object.keys(dec.got).length <= H.MAX_GOT && !!dec.gotTo, enc.length);
  ok('R11: …and the settled payments still count as in', M.payState({ ...CA, ...dec }, Object.keys(many.got).sort()[0], '2027-06-01').state === 'in');
  // 12. history
  const nov = M.monthOverview(base, rem, x.a, '2026-11', true, 1, T2);
  ok('R12: last month (all before the check started) is all received, unchanged', nov.incomeIn === nov.incomeTotal && nov.incomeToCome === 0 && nov.incomeTotal === 150000 + 8645 * 2, J(nov));
  ok('R12: pay added today for a date already past counts as in (it landed before it was added)', M.payState({ ...CA, date: '2027-01-08', createdAt: '2027-01-10T09:00:00Z' }, '2027-01-01', '2027-01-10').state === 'in');
  ok('R12: a future date can’t be "in" without confirming, even before the cut-off', M.payState(CA, '2026-12-11', '2026-12-10').state === 'expected');
}
/* ---------- L: missing data ---------- */
{
  const x = all([], []);
  ok('L: empty: all zeros, no fabricated figures', x.o.incomeTotal === 0 && x.o.bills === 0 && x.o.left === 0 && x.st.safe === 0 && !x.st.hasPay && x.d.left === 0);
  ok('L: empty: headline is "none" and the Today card says nothing', x.h.kind === 'none' && moneyFigure([], [], T, 1, true) === '');
  ok('L: no budget: no spare figure', x.sp === null && x.d.spare === undefined);
  ok('L: zero allocation: no percentage, no daily allowance, no NaN', x.b.rows.every((r) => r.pctUsed === null && r.perDay === 0 && r.state === 'none' && Number.isFinite(r.free)));
  const past = M.budgetSummary([bud('food', 10000)], [], new Map(), '2026-11', 1, T);
  ok('L: a month that has ended has no daily allowance', row(past, 'food').perDay === 0 && past.daysLeft === 0);
  const neg = all([pay('w', 10000, '2026-12-01'), amt('r', 50000)], [bill('r', 'Rent', '2026-12-20')]);
  // 0.69.0: you still have the £100 (rent isn't due till the 20th); the projection shows −£400.
  ok('L: negative stays negative (−£400 projected, plan and safe), you still have £100 now', neg.o.left === -40000 && neg.st.safe === -40000 && neg.st.projected === -40000 && neg.d.projected === -40000 && neg.h.kind === 'have' && neg.h.pence === 10000 && neg.d.left === 10000);
  ok('L: bills without an amount are reported, not guessed', all([], [bill('x', 'Water', '2026-12-10')]).o.billsMissing === 1);
}
/* ---------- K: date boundaries ---------- */
{
  const items = [spend('before', 'food', 100, '2026-12-13'), spend('on', 'food', 200, '2026-12-14'), spend('after', 'food', 400, '2027-01-13'), spend('next', 'food', 800, '2027-01-14')];
  const nov = M.budgetSummary(items, [], new Map(), '2026-11', 14), dec = M.budgetSummary(items, [], new Map(), '2026-12', 14), jan = M.budgetSummary(items, [], new Map(), '2027-01', 14);
  ok('K: payday 14th: the 13th is last month, the 14th starts this one, 13 Jan ends it', nov.totalSpent === 100 && dec.totalSpent === 600 && jan.totalSpent === 800, J([nov.totalSpent, dec.totalSpent, jan.totalSpent]));
  const cfgs = [1, 14, 28, 31, { day: 14, end: 10 }, { day: 25, dates: { '2027-02': { from: '2027-02-20', to: '2027-03-24' } } }, { day: 31, end: 0 }];
  let bad = '';
  for (const c of cfgs) {
    let prevKey = '', prevTo = '';
    for (let d = new Date(2026, 0, 1); d <= new Date(2028, 11, 31); d.setDate(d.getDate() + 1)) {
      const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const k = M.periodKeyFor(day, c), p = M.periodFor(k, c);
      const inside = day >= p.from && day <= p.to, gap = M.payCfg(c).end > 0 && day > p.to;   // an early end day leaves days out on purpose
      if (!inside && !gap) { bad = `${J(c)} ${day} → ${k} ${p.from}..${p.to}`; break; }
      if (k !== prevKey) { if (prevTo && p.from <= prevTo) { bad = `${J(c)} overlap at ${day}`; break; } prevKey = k; prevTo = p.to; }
    }
    if (bad) break;
  }
  ok('K: 2026–2028 (incl. leap day 2028) under 7 pay setups: every day is in exactly one money month, no overlaps', !bad, bad);
  const r31 = bill('r', 'Rent', '2027-01-31', { repeat: 'monthly' });
  const occ = M.billsInRange([r31], '2027-01-01', '2028-12-31').map((y) => y.date);
  ok('K: a monthly bill on the 31st lands once a month (28 Feb 2027, 29 Feb 2028)', occ.length === 24 && occ.includes('2027-02-28') && occ.includes('2028-02-29') && new Set(occ).size === 24, occ.join());
  ok('K: working it out again gives the same answer (no duplicates on recalculation)', J(M.billsInRange([r31], '2027-01-01', '2027-12-31')) === J(M.billsInRange([r31], '2027-01-01', '2027-12-31')));
  const wk = pay('wk', 10000, '2027-03-26', { freq: 'weekly', createdAt: '2027-03-01T00:00:00Z' });
  ok('K: weekly pay across the March clock change lands every 7 days', M.incomeInRange([wk], '2027-03-20', '2027-04-30').map((y) => y.date).join() === '2027-03-26,2027-04-02,2027-04-09,2027-04-16,2027-04-23,2027-04-30');
}
/* ---------- 0.72.0: the bank balance you type (Luke, 16 Dec: "we have about 900, why does it say 1,300") ---------- */
{
  // Luke's case: worked out says £1,397.31 but the bank says about £900 (money that left without being ticked/logged).
  const rem = [bill('dd1', 'Council tax', '2026-12-15', { done: false }), bill('late', 'Phone', '2026-12-20'), bill('early', 'Gym', '2026-12-28', { done: true })];
  const base = [pay('wage', 201380, '2026-12-14', { got: { '2026-12-14': { p: 201380, d: '2026-12-14' } } }), amt('dd1', 9000), amt('late', 2500), amt('early', 3000),
    spend('s-before', 'food', 4000, '2026-12-15', { createdAt: '2026-12-15T07:00:00.000Z' }), spend('s-after', 'food', 1500, '2026-12-15', { createdAt: '2026-12-15T09:30:00.000Z' })];
  const a = M.inheritAmounts(rem, M.amountMap(base));
  const rec = M.balanceRecord(90000, '2026-12-15T08:30:00.000Z', T, base, rem, a, 1);
  ok('bank: the record remembers bills due by today not ticked, and bills already paid early', J(rec.unpaid) === J(['dd1']) && J(rec.ahead) === J(['early']), J(rec));
  const items = [...base, { id: 'bal', ...rec }], x = all(items, rem);
  ok('bank: You have now starts from the typed balance (£900 − £15 spent after it)', x.st.have === 90000 - 1500 && x.st.bank.pence === 90000, x.st.have);
  ok('bank: spending logged before the balance (same day) isn’t taken off again', x.st.bank.spent === 1500, x.st.bank.spent);
  ok('bank: pay confirmed before the balance isn’t added again', x.st.bank.payIn === 0, x.st.bank.payIn);
  ok('bank: a bill paid early (already ticked) isn’t taken off again', x.st.bank.billsOut === 0, x.st.bank.billsOut);
  // later: tick the council tax (it was in the unpaid snapshot) → it comes off now
  const rem2 = rem.map((r) => (r.id === 'dd1' ? { ...r, done: true } : r)), y = all(items, rem2);
  ok('bank: a bill left unpaid at the balance comes off when ticked later', y.st.have === 90000 - 1500 - 9000, y.st.have);
  // the phone bill (due later) ticked → comes off
  const rem3 = rem2.map((r) => (r.id === 'late' ? { ...r, done: true } : r)), z = all(items, rem3, { today: '2026-12-21' });
  ok('bank: a bill due after the balance comes off once paid', z.st.bank.billsOut === 9000 + 2500, z.st.bank.billsOut);
  ok('bank: safe to spend = have − bills still due', x.st.safe === x.st.have - x.st.billsDue, J([x.st.safe, x.st.have, x.st.billsDue]));
  // pay: confirmed later the same day (with time) counts; confirmed with no time (inside the balance sheet) doesn't
  const p2 = pay('bonus', 5000, T, { got: { [T]: { p: 5000, d: T, t: '2026-12-15T10:00:00.000Z' } } }), w = all([...items, p2], rem);
  ok('bank: pay confirmed after the balance (same day) is added', w.st.bank.payIn === 5000 && w.st.have === 90000 - 1500 + 5000, w.st.bank.payIn);
  const p3 = pay('bonus', 5000, T, { got: { [T]: { p: 5000, d: T } } }), v = all([...items, p3], rem);
  ok('bank: pay ticked inside the balance sheet (no time) counts as already in the balance', v.st.bank.payIn === 0, v.st.bank.payIn);
  // overdrawn
  const o = all([...base, { id: 'bal', ...M.balanceRecord(-25000, '2026-12-15T08:30:00.000Z', T, base, rem, a, 1) }], rem);
  ok('bank: an overdrawn balance works (−£250 − £15)', o.st.have === -26500, o.st.have);
  // newest balance wins; a partner's balance is never used
  const two = all([...items, { id: 'bal0', ...rec, pence: 1, at: '2026-12-10T08:00:00.000Z', day: '2026-12-10' }, { id: 'balP', ...rec, pence: 777, at: '2026-12-15T12:00:00.000Z', ownerId: 'partner' }], rem);
  ok('bank: the newest of my balances is used, never a partner’s', two.st.bank.pence === 90000, two.st.bank.pence);
  // without a balance, nothing changes
  const none = all(base, rem);
  ok('bank: with no balance, worked out as before', !none.st.bank && none.st.have === none.st.moneyIn - none.st.billsPaid - none.st.spending);
  // Today card + display
  ok('bank: Today card and kitchen display show the same You have now', x.h.pence === x.st.have && x.d.left === x.st.have && x.d.left - (x.d.in - x.d.bills - x.d.spending) === 90000, J(x.d));
  // storage: round trip, under 500 characters with lots of bills, never shared
  const ids = Array.from({ length: 12 }, () => '0123456789abcdef0123456789abcdef0123');
  const big = { kind: 'balance', title: 'Bank balance', text: '', pence: -12345, at: '2026-12-15T08:30:00.000Z', day: T, unpaid: ids.map((s, i) => s.slice(0, 34) + i), ahead: ids.map((s, i) => s.slice(0, 33) + 'p' + i) };
  const enc = encode(big), back = normalise({ kind: 'balance', title: 'Bank balance', ...decode('balance', enc) });
  ok('bank: stored value stays under 500 characters (drops extra ids if needed)', enc.length <= 500, enc.length);
  ok('bank: round trip keeps amount, time and day', back && back.pence === -12345 && back.at === big.at && back.day === T, J(back));
  const small = { ...rec }, back2 = normalise({ kind: 'balance', title: 'Bank balance', ...decode('balance', encode(small)) });
  ok('bank: round trip keeps the unpaid and paid-early lists', J(back2.unpaid) === J(rec.unpaid) && J(back2.ahead) === J(rec.ahead), J(back2));
  const inc = pay('wage', 100, T, { got: { [T]: { p: 100, d: T, t: '2026-12-15T10:00:12.345Z' } } }), inc2 = normalise({ kind: 'income', title: 'wage', ...decode('income', encode(inc)) });
  const U = '11111111-1111-4111-8111-111111111111', row = toRow('household', { id: '22222222-2222-4222-8222-222222222222', ...rec, createdAt: CA }, U, { circleId: '33333333-3333-4333-8333-333333333333', incomeShare: true });
  ok('bank: the balance is never shared with a partner (no circle on its row)', row && !row.circle_id && row.category === 'balance', J(row));
  const fr = fromRow('household_info', { ...row, owner_id: U, created_at: CA, updated_at: CA });
  ok('bank: it reads back from the database as a balance', fr && fr.kind === 'balance' && fr.pence === rec.pence, J(fr));
  ok('bank: a pay confirmation keeps its time to the minute', inc2.got[T].t === '2026-12-15T10:00:00.000Z', J(inc2.got));
}
/* ---------- 0.96.0 decision 2: logging spending is free, and it counts for free plans too ---------- */
{
  const rem = [bill('rent', 'Rent', '2026-12-20')];
  const items = [pay('wage', 150000, '2026-12-01'), amt('rent', 70000), spend('s1', 'food', 4500, '2026-12-05'), spend('s2', 'transport', 3000, '2026-12-08'), bud('food', 30000)];
  const free = all(items, rem, { today: '2026-12-10', premium: false }), pro = all(items, rem, { today: '2026-12-10', premium: true });
  ok('free: You have now takes off logged spending', free.h.kind === 'have' && free.h.pence === 150000 - 7500, J(free.h));
  ok('free: same You have now as Premium (spending isn\u2019t a Premium thing any more)', free.h.pence === pro.h.pence && free.st.safe === pro.st.safe);
  ok('free: By payday = have − rent still to pay', free.h.projected === 150000 - 7500 - 70000, J(free.h));
  ok('free: no budget plan (spare stays Premium)', free.h.spare === null && pro.h.spare !== null);
  ok('free: kitchen display counts the spending, no spare', free.d.spending === 7500 && free.d.left === 150000 - 7500 && !('spare' in free.d), J(free.d));
  ok('free: Overview Left = pay − bills − spending', free.o.left === 150000 - 70000 - 7500 && free.o.spending === 7500, J(free.o));
}
/* ---------- reconciliation: every screen agrees, on 120 generated households ---------- */
{
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  const cats = M.BUDGET_CATS.map(([k]) => k), names = ['Rent', 'Council tax', 'EDF', 'Water', 'Phone', 'Netflix', 'Car', 'Gym'];
  let first = '';
  for (let n = 0; n < 120 && !first; n++) {
    const pd = [1, 14, 28, 31, { day: 25, end: 20 }][n % 5], today = `2026-${String(1 + rnd(12)).padStart(2, '0')}-${String(1 + rnd(28)).padStart(2, '0')}`, premium = n % 3 !== 0;
    const items = [], rem = [];
    for (let i = 0; i < 1 + rnd(3); i++) items.push(pay(`p${i}`, 1000 + rnd(300000), `2026-${String(1 + rnd(12)).padStart(2, '0')}-${String(1 + rnd(28)).padStart(2, '0')}`, { freq: ['monthly', 'weekly', 'fortnightly', 'fourweekly', 'once'][rnd(5)], createdAt: '2025-12-01T00:00:00Z' }));
    for (let i = 0; i < rnd(8); i++) { const id = `b${i}`; rem.push(bill(id, names[i], `2026-${String(1 + rnd(12)).padStart(2, '0')}-${String(1 + rnd(28)).padStart(2, '0')}`, { repeat: ['', 'monthly', 'weekly', 'yearly'][rnd(4)], done: !!rnd(2), createdAt: '2025-12-01T00:00:00Z' })); if (rnd(5)) items.push(amt(id, 100 + rnd(90000), { bc: cats[rnd(8)], dd: !!rnd(2) })); }
    for (let i = 0; i < rnd(25); i++) items.push(spend(`s${i}`, cats[rnd(8)], 50 + rnd(20000), `2026-${String(1 + rnd(12)).padStart(2, '0')}-${String(1 + rnd(28)).padStart(2, '0')}`));
    for (const c of cats) if (rnd(3) === 0) items.push(bud(c, 1000 + rnd(80000)));
    if (n % 4 === 1) items.push({ id: 'bal', kind: 'balance', title: 'Bank balance', pence: rnd(400000) - 100000, at: `${today}T08:00:00.000Z`, day: today, unpaid: rem.slice(0, 2).map((r) => r.id) });
    const x = all(items, rem, { today, pd, premium });
    const checks = {
      'Overview Bills = Bills tab to pay + paid': x.o.bills === x.ms.toPay + x.ms.paid,
      'Categories spent + due = Overview bills + spending': x.b.totalSpent + x.b.totalDue === x.o.bills + (premium ? x.o.spending : M.spendInRange(items, M.periodFor(x.ym, pd).from, M.periodFor(x.ym, pd).to).reduce((s, e) => s + e.pence, 0)),
      'chart slices add up to Spent': x.br.rows.reduce((s, r) => s + r.spent, 0) === x.b.totalSpent,
      'Transactions out + still due = Categories spent + due': x.tx.total + x.tx.dueTotal === x.b.totalSpent + x.b.totalDue,
      'Money in = received + still to come': x.o.incomeIn + x.o.incomeToCome === x.o.incomeTotal,
      'Timeline end = Left after bills': x.tl.end === x.o.leftAfterBills,
      'Timeline after spending = Left': x.tl.endAfterSpending === x.o.left,   // 0.96.0: free plans count spending too
      // 0.69.0: the display shows what has actually happened (in − bills paid − spending = what you have)
      'kitchen display = what you have now': x.st.bank ? x.d.left === x.st.have && x.d.in === x.st.bank.payIn && x.d.left - (x.d.in - x.d.bills - x.d.spending) === x.st.bank.pence : x.st.hasPay ? x.d.in === x.st.moneyIn && x.d.bills === x.st.billsPaid && x.d.left === x.st.have && x.d.in - x.d.bills - x.d.spending === x.d.left && x.d.projected === x.st.projected : x.d.in === x.o.incomeIn,
      'have = pay in − bills paid − spending (or balance + changes since); projected = safe + expected': (x.st.bank ? x.st.have === x.st.bank.pence + x.st.bank.payIn - x.st.bank.billsOut - x.st.bank.spent : x.st.have === x.st.moneyIn - x.st.billsPaid - x.st.spending) && x.st.projected === x.st.safe + x.st.expected && x.st.safe === x.st.have - x.st.billsDue,
      'expected pay is never in money you have': x.st.expectedList.every((p) => p.state === 'expected' || p.state === 'late'),
      'spare = Left − budget still to spend': !x.sp || x.sp.pence === x.o.left - x.b.toCome,
      'display spare = Overview spare': (x.sp ? x.sp.pence : undefined) === x.d.spare,
      'headline matches its source': x.h.kind === 'have' ? x.h.pence === x.st.have && x.h.projected === x.st.projected : x.h.kind === 'spare' ? x.h.pence === x.sp.pence : x.h.kind === 'safe' ? x.h.pence === x.st.safe : true,
      'category free = limit − spent − due (uncapped)': x.b.rows.every((r) => r.free === r.limit - r.spent - r.due),
      'whole pence everywhere': [x.o.left, x.st.safe, x.st.perDay, x.b.toCome, x.tl.end].every(Number.isInteger),
    };
    for (const [k, v] of Object.entries(checks)) if (!v) { first = `household ${n} (${J(pd)}, ${today}, premium ${premium}): ${k}`; break; }
  }
  ok('reconciliation: 15 cross-screen checks hold on 120 generated households', !first, first);
}
console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
