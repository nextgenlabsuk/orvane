// Money audit (0.67.0): the brief's scenarios, cross-screen reconciliation and date boundaries, run against the real engine
// (app/js/money-logic.js). Test data only, never anyone's real records.   Run: node tests/money_scenarios_test.mjs
import * as M from '../app/js/money-logic.js';
import { moneyFigure } from '../app/js/today-logic.js';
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
  const o = M.monthOverview(items, rem, a, ym, premium, pd, today), b = M.budgetSummary(items, rem, a, ym, pd, today);
  return { a, ym, o, b, sp: premium ? M.spareAfterBudget(o, b) : null, st: M.safeToSpend(items, rem, a, today, pd, premium), ms: M.monthSummary(rem, a, today, pd, ym),
    tl: M.moneyTimeline(items, rem, a, ym, pd, today, premium), d: M.displayFigures(items, rem, a, today, pd, premium), h: M.moneyHeadline(items, rem, a, today, pd, premium),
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
  ok('A: kitchen display and Today card show the same spare', x.d.spare === 70000 && moneyFigure(items, rem, T, 1, true) === '£700.00 spare after budget', moneyFigure(items, rem, T, 1, true));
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
  ok('E: on the day it lands it counts as in', after.o.incomeIn === 200000 && after.st.moneyIn === 200000);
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
  ok('L: negative left stays negative (−£400)', neg.o.left === -40000 && neg.st.safe === -40000 && neg.d.left === -40000 && neg.h.pence === -40000);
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
    const x = all(items, rem, { today, pd, premium });
    const checks = {
      'Overview Bills = Bills tab to pay + paid': x.o.bills === x.ms.toPay + x.ms.paid,
      'Categories spent + due = Overview bills + spending': x.b.totalSpent + x.b.totalDue === x.o.bills + (premium ? x.o.spending : M.spendInRange(items, M.periodFor(x.ym, pd).from, M.periodFor(x.ym, pd).to).reduce((s, e) => s + e.pence, 0)),
      'chart slices add up to Spent': x.br.rows.reduce((s, r) => s + r.spent, 0) === x.b.totalSpent,
      'Transactions out + still due = Categories spent + due': x.tx.total + x.tx.dueTotal === x.b.totalSpent + x.b.totalDue,
      'Money in = received + still to come': x.o.incomeIn + x.o.incomeToCome === x.o.incomeTotal,
      'Timeline end = Left after bills': x.tl.end === x.o.leftAfterBills,
      'Timeline after spending = Left': x.tl.endAfterSpending === (premium ? x.o.left : x.o.leftAfterBills),
      'kitchen display = Overview': x.d.in === x.o.incomeTotal && x.d.bills === x.o.bills && x.d.left === (premium ? x.o.left : x.o.leftAfterBills),
      'spare = Left − budget still to spend': !x.sp || x.sp.pence === x.o.left - x.b.toCome,
      'display spare = Overview spare': (x.sp ? x.sp.pence : undefined) === x.d.spare,
      'headline matches its source': x.h.kind === 'spare' ? x.h.pence === x.sp.pence : x.h.kind === 'safe' ? x.h.pence === x.st.safe : true,
      'category free = limit − spent − due (uncapped)': x.b.rows.every((r) => r.free === r.limit - r.spent - r.due),
      'whole pence everywhere': [x.o.left, x.st.safe, x.st.perDay, x.b.toCome, x.tl.end].every(Number.isInteger),
    };
    for (const [k, v] of Object.entries(checks)) if (!v) { first = `household ${n} (${J(pd)}, ${today}, premium ${premium}): ${k}`; break; }
  }
  ok('reconciliation: 13 cross-screen checks hold on 120 generated households', !first, first);
}
console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
