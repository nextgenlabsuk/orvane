// Run: node tests/duplicates_logic_test.mjs — 0.100.3 Find duplicates. Test data only.
import { findDuplicates, stopSeries, duplicateCount } from '../app/js/duplicates-logic.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const ME = 'L', SO = 'S';
const bill = (id, title, date, o = {}) => ({ id, kind: 'bill', title, date, repeat: '', done: false, createdAt: `2026-12-0${id.length}T10:00:00Z`, ...o });
// the real-life case: Sonya's Phones series (Nov, paid) + Luke's (Dec deleted, Jan to come)
const rem = [bill('n', 'Phones', '2026-11-24', { repeat: 'monthly', done: true, ownerId: SO, createdAt: '2026-12-07T15:00:00Z' }),
  bill('o', 'Phones', '2026-10-24', { repeat: 'monthly', done: true, ownerId: ME, createdAt: '2026-10-01T10:00:00Z' }),
  bill('j', 'Phones', '2027-01-24', { repeat: 'monthly', ownerId: ME, createdAt: '2026-12-09T12:00:00Z' }),
  bill('r1', 'Rent', '2026-12-01', { repeat: 'monthly', done: true }), bill('r2', 'Rent', '2027-01-01', { repeat: 'monthly', ownerId: ME }),
  bill('g1', 'Gas', '2026-12-28'), bill('g2', "gas", '2026-12-28'), bill('g3', 'Gas', '2027-01-28'),
  { id: 'e1', kind: 'event', title: 'Dentist', date: '2026-12-29', time: '09:00' }, { id: 'e2', kind: 'event', title: 'Dentist', date: '2026-12-29', time: '09:00' }, { id: 'e3', kind: 'event', title: 'Dentist', date: '2026-12-29', time: '14:00' }];
const S = { reminders: rem,
  household: [{ id: 'p1', kind: 'income', title: 'Universal', pence: 201380, freq: 'monthly' }, { id: 'p2', kind: 'income', title: 'universal', pence: 201380, freq: 'monthly', ownerId: SO }, { id: 'p3', kind: 'income', title: 'Universal', freq: 'weekly' },
    { id: 'c1', kind: 'chore', title: 'Bins' }, { id: 'c2', kind: 'chore', title: 'bins' }, { id: 'k1', kind: 'stock', title: 'Oreos', count: 2 }, { id: 'k2', kind: 'stock', title: "Oreo's", count: 0 }],
  shopping: [{ id: 's1', name: 'Milk' }, { id: 's2', name: 'milk', quantity: '2' }, { id: 's3', name: 'Milk', checked: true }, { id: 's4', name: 'Bread' }],
  tasks: [{ id: 't1', title: 'Ring GP', date: '2026-12-29' }, { id: 't2', title: 'Ring GP', date: '2026-12-29' }, { id: 't3', title: 'Ring GP', date: '2026-12-29', completed: true }] };
const G = findDuplicates(S, ME), by = (k, t) => G.filter((g) => g.kind === k && (!t || g.title.toLowerCase() === t.toLowerCase()));
const ph = by('bill', 'Phones');
ok(ph.length === 1 && ph[0].items.length === 2 && ph[0].items.every((i) => i.series), `Phones: one group, Sonya's copy + Luke's copy (${JSON.stringify(ph.map((g) => g.items.map((i) => i.id)))})`);
ok(ph[0] && ph[0].items.map((i) => i.id).sort().join() === 'j,n', 'Phones: each person’s latest record stands for their copy');
ok(!by('bill', 'Rent').length, 'Rent: my record with and without my id on it is ONE copy, not a duplicate');
const gas = by('bill', 'Gas');
ok(gas.length === 1 && gas[0].items.map((i) => i.id).join() === 'g1,g2', 'Gas: same bill twice on the same day (different case) → duplicate; next month’s is not');
ok(by('event', 'Dentist').length === 1 && by('event', 'Dentist')[0].items.length === 2, 'Dentist: same day + time twice; the 14:00 one is separate');
ok(by('pay', 'Universal').length === 1 && by('pay', 'Universal')[0].items.map((i) => i.id).join() === 'p1,p2', 'Pay: same name + how often (even across partners); weekly is different');
ok(by('shopping', 'Milk').length === 1 && by('shopping', 'Milk')[0].items.length === 2, 'Shopping: twice on the list; ticked-off one ignored');
ok(!by('shopping', 'Bread').length, 'Bread once: not a duplicate');
ok(by('task', 'Ring GP').length === 1 && by('task', 'Ring GP')[0].items.length === 2, 'Tasks: done one ignored');
ok(by('chore').length === 1 && by('stock').length === 1, 'Chores and kitchen items: names match regardless of case/apostrophe');
ok(G[0].kind === 'bill', 'bills listed first');
ok(duplicateCount(S, ['bill', 'pay'], ME) === 3, `Money nudge count: bills + pay (${duplicateCount(S, ['bill', 'pay'], ME)})`);
ok(findDuplicates({}, ME).length === 0, 'nothing → none');
// removing Luke's copy of Phones: Jan deleted, his old paid October keeps its history but stops repeating
const sLuke = stopSeries(rem, rem.find((r) => r.id === 'j'), ME);
ok(sLuke.remove.join() === 'j' && sLuke.stop.join() === 'o', `stopSeries (Luke's copy): ${JSON.stringify(sLuke)}`);
const sSon = stopSeries(rem, rem.find((r) => r.id === 'n'), ME);
ok(sSon.remove.length === 0 && sSon.stop.join() === 'n', `stopSeries (Sonya's copy): ${JSON.stringify(sSon)}`);
// after stopping one copy there's no duplicate left
const after = rem.filter((r) => !sLuke.remove.includes(r.id)).map((r) => (sLuke.stop.includes(r.id) ? { ...r, repeat: '' } : r));
ok(!findDuplicates({ ...S, reminders: after }, ME).some((g) => g.kind === 'bill' && g.title === 'Phones'), 'after stopping Luke’s copy, Phones is no longer doubled');
console.log(`duplicates_logic: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
