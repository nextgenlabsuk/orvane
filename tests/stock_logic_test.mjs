// Run: node tests/stock_logic_test.mjs — 0.99.4 Kitchen stock: adding bought items, steps, groups, storage form.
import { boughtChange, stepStock, stockGroups, findStock, pastShopping, MAX_STOCK_ITEMS } from '../app/js/stock-logic.js';
import { encode, decode, normalise } from '../app/js/household-logic.js';
import { toRow, fromRow, SHARED_KINDS } from '../app/js/mapping.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

const S = [{ id: 's1', kind: 'stock', title: 'Oreos', count: 1, cat: 'other' }, { id: 's2', kind: 'stock', title: 'Milk', count: 0, cat: 'dairy' }, { id: 'n1', kind: 'note', title: 'Wifi' }];
eq(boughtChange(S, { name: 'Oreos', quantity: '2 packs' }), { update: { id: 's1', count: 3 }, added: 2 }, '"Oreos 2 packs" tops Oreos up by 2');
eq(boughtChange(S, { name: "oreo's", quantity: '' }).update, { id: 's1', count: 2 }, 'matches regardless of case/apostrophe');
eq(boughtChange(S, { name: 'Milk', quantity: '2 litres' }).update, { id: 's2', count: 2 }, 'run-out item comes back (2 litres = 2)');
eq(boughtChange(S, { name: 'Bananas', quantity: '6', category: 'produce' }), { create: { kind: 'stock', title: 'Bananas', text: '', count: 6, cat: 'produce' }, added: 6 }, 'new item created with its aisle');
eq(boughtChange(S, { name: 'Mince', quantity: '500g' }).create.count, 1, '"500g" counts as 1');
eq(boughtChange(S, { name: 'Bread', quantity: '' }).create.cat, 'bakery', 'aisle guessed when missing');
ok(boughtChange(S, { name: ' ' }) === null, 'no name → nothing');
eq(boughtChange([{ id: 'x', kind: 'stock', title: 'Eggs', count: 998 }], { name: 'Eggs', quantity: '12' }).update.count, 999, 'never above 999');
const full = Array.from({ length: MAX_STOCK_ITEMS }, (_, i) => ({ id: `k${i}`, kind: 'stock', title: `Item ${i}`, count: 1 }));
ok(boughtChange(full, { name: 'New thing' }) === null && boughtChange(full, { name: 'Item 3' }).update, 'full kitchen: no new items, existing still topped up');
eq([stepStock(2, -1), stepStock(0, -1), stepStock(999, 1), stepStock(undefined, 1)], [1, 0, 999, 1], 'steps stay 0–999');
ok(findStock(S, 'MILK').id === 's2' && findStock(S, 'Wifi') === null, 'findStock ignores other kinds');
const g = stockGroups([...S, { id: 's3', kind: 'stock', title: 'Apples', count: 4, cat: 'produce' }, { id: 's4', kind: 'stock', title: 'Butter', count: 0, cat: 'dairy' }]);
eq(g.aisles.map((a) => [a.key, a.items.map((i) => i.title)]), [['produce', ['Apples']], ['other', ['Oreos']]], 'in the kitchen: by aisle in walk-round order');
eq(g.out.map((i) => i.title), ['Butter', 'Milk'], 'run out: A–Z');
eq([g.inCount, g.outCount], [2, 2], 'counts');
// storage
const rec = { kind: 'stock', title: 'Oreos', text: '', count: 3, cat: 'other' };
eq(encode(rec), '{"n":3,"c":"other"}', 'encode');
eq(decode('stock', '{"n":3,"c":"other"}'), { text: '', count: 3, cat: 'other' }, 'decode');
eq(decode('stock', 'junk'), { text: '', count: 0, cat: 'other' }, 'decode junk');
eq(normalise({ kind: 'stock', title: 'Oreos', count: -4, cat: 'nope' }), { kind: 'stock', title: 'Oreos', text: '', count: 0, cat: 'other' }, 'normalise clamps');
ok(SHARED_KINDS.includes('stock'), 'stock is shared like chores');
const row = toRow('household', { id: '33333333-3333-4333-8333-333333333333', ...rec, createdAt: '2026-12-24T10:00:00.000Z', updatedAt: '2026-12-24T10:00:00.000Z' }, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { circleId: '99999999-9999-4999-8999-999999999999' });
ok(row.category === 'stock' && row.label === 'Oreos' && row.value === '{"n":3,"c":"other"}' && row.circle_id === '99999999-9999-4999-8999-999999999999', 'toRow: shared row with the circle id');
const back = fromRow('household_info', { ...row, synced_at: 'x' });
eq([back.kind, back.title, back.count, back.cat], ['stock', 'Oreos', 3, 'other'], 'fromRow round trip');
// 0.100.1 Add past shopping
{
  const P = pastShopping({ today: '2026-12-24',
    shopping: [{ name: 'Oreos', quantity: '2 packs', checked: true }, { name: 'Bananas', checked: false }, { name: 'Bread', checked: true }, { name: 'Ham', quantity: '', checked: true }],
    receipts: [{ date: '2026-12-20', items: [{ name: "oreo's", quantity: 3 }, { name: 'Eggs', quantity: 1 }, { name: 'Ham', quantity: 1 }] }, { date: '2026-10-01', items: [{ name: 'Old jam', quantity: 1 }] }, { date: '2026-12-26', items: [{ name: 'Future', quantity: 1 }] }],
    stock: [{ kind: 'stock', title: 'bread', count: 0 }] });
  eq(P.map((p) => p.name), ['Eggs', 'Ham', 'Oreos'], 'past shopping: ticked + recent receipts, A–Z');
  ok(!P.some((p) => p.name === 'Bananas'), 'past shopping: unticked items are left out');
  ok(!P.some((p) => /bread/i.test(p.name)), 'past shopping: already in the kitchen (even run out) is left out');
  ok(!P.some((p) => /jam|future/i.test(p.name)), 'past shopping: receipts older than 30 days or in the future are left out');
  const o = P.find((p) => p.name === 'Oreos');
  ok(o.count === 3 && o.from === 'both', `past shopping: same thing from list + receipt counts once, bigger amount (${JSON.stringify(o)})`);
  ok(P.find((p) => p.name === 'Eggs').cat === 'dairy', 'past shopping: aisle guessed for receipt lines');
  eq(pastShopping({}), [], 'past shopping: nothing → empty');
}
console.log(`stock_logic: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
