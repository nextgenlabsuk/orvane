// 0.100.2: a direct debit has gone out from midnight on its due day, before anything ticks it: a real bill, a repeat
// Hivora works out (not made yet) and a partner's bill. Test data only.   Run: node tests/money_dd_midnight_test.mjs
import * as M from '../app/js/money-logic.js';
let pass = 0, fail = 0; const ok = (n, c, d = '') => { c ? pass++ : fail++; if (!c || process.env.VERBOSE) console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  <- ' + d}`); };
const CA = '2026-10-01T10:00:00Z';
const bill = (id, title, date, o = {}) => ({ id, kind: 'bill', title, date, repeat: '', done: false, createdAt: CA, ...o });
const amt = (bid, pence, o = {}) => ({ id: `a-${bid}`, kind: 'amount', title: bid, pence, ...o });
const pay = (id, pence, date, o = {}) => ({ id, kind: 'income', title: id, pence, freq: 'once', date, createdAt: CA, ...o });
const fig = (items, rem, today) => { const a = M.inheritAmounts(rem, M.amountMap(items)); return { a, st: M.safeToSpend(items, rem, a, today, 14, true), tl: M.moneyTimeline(items, rem, a, M.periodKeyFor(today, 14), 14, today, true), ms: M.monthSummary(rem, a, today, 14) }; };
const items = [pay('uc', 201380, '2026-12-14', { got: { '2026-12-14': { p: 201380, d: '2026-12-14' } } }), amt('ph', 5225, { dd: true }), amt('gas', 4000)];

// 1. a real direct debit, not ticked yet: the day before it's still to pay, from midnight on the day it's paid
{
  const rem = [bill('ph', 'Phones', '2026-12-24')];
  const before = fig(items, rem, '2026-12-23'), on = fig(items, rem, '2026-12-24');
  ok('day before: not paid, You have now untouched', before.st.have === 201380 && before.st.billsPaid === 0, JSON.stringify([before.st.have, before.st.billsPaid]));
  ok('on the day, unticked: taken off You have now', on.st.have === 201380 - 5225 && on.st.billsPaid === 5225, JSON.stringify([on.st.have, on.st.billsPaid]));
  ok('on the day: timeline row says paid', on.tl.rows.find((r) => r.id === 'ph').paid === true);
  ok('on the day: month summary counts it paid', on.ms.paid === 5225, JSON.stringify(on.ms));
  ok('safe to spend unchanged by it (it was always going out)', before.st.safe === on.st.safe, JSON.stringify([before.st.safe, on.st.safe]));
}
// 2. a repeat Hivora works out from last month (the real record is a month old)
{
  const rem = [bill('ph', 'Phones', '2026-11-24', { repeat: 'monthly', done: true })];
  const on = fig(items, rem, '2026-12-24'), before = fig(items, rem, '2026-12-23');
  const r = on.tl.rows.find((x) => x.date === '2026-12-24');
  ok('worked-out repeat: paid on its day', r && r.projected && r.paid === true, JSON.stringify(r));
  ok('worked-out repeat: taken off You have now on the day, not before', on.st.have === 201380 - 5225 && before.st.have === 201380, JSON.stringify([before.st.have, on.st.have]));
}
// 3. a bill not paid by direct debit is untouched
{
  const rem = [bill('gas', 'Gas', '2026-12-24')];
  const on = fig(items, rem, '2026-12-24');
  ok('not a direct debit: still due today until you tick it', on.st.billsPaid === 0 && on.tl.rows.find((r) => r.id === 'gas').paid === false);
}
// 4. ticked anyway: counted once
{
  const rem = [bill('ph', 'Phones', '2026-12-24', { done: true })];
  ok('ticked and due: counted once', fig(items, rem, '2026-12-24').st.billsPaid === 5225);
}
// 5. with a bank balance typed the morning of the day: the direct debit was already out, so it isn't taken off again
{
  const rem = [bill('ph', 'Phones', '2026-12-24')];
  const a = M.inheritAmounts(rem, M.amountMap(items));
  ok('the "anything not happened yet?" list skips a direct debit due today', M.balanceChecklist(items, rem, a, '2026-12-24', 14).bills.length === 0);
  const bal = M.balanceRecord(111684, '2026-12-24T10:00:00.000Z', '2026-12-24', items, rem, a, 14);
  const st = M.safeToSpend([...items, { id: 'bal', ...bal }], rem, a, '2026-12-24', 14, true);
  ok('balance typed on the day: You have now = the balance (not minus Phones again)', st.have === 111684, String(st.have));
  const next = M.safeToSpend([...items, { id: 'bal', ...M.balanceRecord(111684, '2026-12-23T10:00:00.000Z', '2026-12-23', items, rem, a, 14) }], rem, a, '2026-12-24', 14, true);
  ok('balance typed the day before: Phones comes off at midnight', next.have === 111684 - 5225, String(next.have));
}
console.log(`\n${pass}/${pass + fail} passed`); process.exit(fail ? 1 : 0);
