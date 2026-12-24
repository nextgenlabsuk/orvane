// Run: node tests/receipt_logic_test.mjs — 0.99.2 receipt scan: matching receipt lines to the shopping list, list items, sizes.
// Also the server's receipt cleaning (supabase/functions/assistant/receipt.ts) via --experimental-strip-types when available.
import { keyWords, fit, matchReceipt, toListItems, listNameFor, gbp, fitSize, normaliseReceipt, sortReceipts, receiptTotal, receiptMonths } from '../app/js/receipt-logic.js';
import { toRow, fromRow, tableFor, colFor, SYNC_COLLECTIONS } from '../app/js/mapping.js';
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`);

eq(keyWords("Oreo's Original Twin"), ['oreo'], 'keyWords drop noise + apostrophe');
eq(keyWords('M Free range eggs'), ['egg'], 'own-brand M and "free range" dropped, plural');
eq(keyWords('Tate & Lyle sugar'), ['tate', 'lyle', 'sugar'], '& handled');
ok(fit('Oreos', 'Oreo original twin') > 0, 'Oreos ~ Oreo original twin');
ok(fit('bread', 'Hovis bread') > 0, 'bread ~ Hovis bread');
ok(fit('eggs', 'Free range eggs') > 0, 'eggs ~ free range eggs');
ok(fit('cream cheese', 'Philadelphia cheese') === 0, 'cream cheese needs both words');
ok(fit('milk', 'Monster ultra') === 0, 'milk !~ Monster');
ok(fit('sugar', 'Icing sugar') > 0 && fit('sugar', 'Tate & Lyle sugar') > 0, 'sugar matches both');
ok(fit('icing sugar', 'Icing sugar') > fit('sugar', 'Icing sugar'), 'exact name scores higher');
ok(fit('', 'x') === 0 && fit('x', '') === 0, 'empty');
ok(fit('Biscuits', 'Biscuit') > 0, 'singular/plural');

const receipt = [
  { name: 'Dr Oetker flavouring', quantity: 1, pence: 125 }, { name: 'Party fairy cakes', quantity: 1, pence: 250 }, { name: 'Monster Ultra', quantity: 1, pence: 1000 },
  { name: 'Hovis bread', quantity: 2, pence: 278 }, { name: 'Tate & Lyle sugar', quantity: 1, pence: 109 }, { name: 'Icing sugar', quantity: 1, pence: 250 },
  { name: 'Baked beans', quantity: 1, pence: 150 }, { name: 'Free range eggs', quantity: 1, pence: 335 }, { name: 'Oreo original twin', quantity: 1, pence: 200 },
];
const shopping = [
  { id: 's1', name: 'Oreos', quantity: '2 packs', checked: false }, { id: 's2', name: 'Bread', checked: false }, { id: 's3', name: 'Sugar', checked: false },
  { id: 's4', name: 'Icing sugar', checked: false }, { id: 's5', name: 'Milk', checked: false }, { id: 's6', name: 'Eggs', checked: true }, { id: 's7', name: 'Beans', checked: false },
];
const m = matchReceipt(receipt, shopping);
const byShop = Object.fromEntries(m.map((x) => [x.shopId, x.line]));
eq(byShop.s1, 8, 'Oreos → Oreo line');
eq(byShop.s2, 3, 'Bread → Hovis bread');
eq(byShop.s4, 5, 'Icing sugar → icing sugar line (best fit wins)');
eq(byShop.s3, 4, 'Sugar → the other sugar line, not the icing sugar one');
eq(byShop.s7, 6, 'Beans → baked beans');
ok(!('s5' in byShop), 'Milk not bought → not matched');
ok(!('s6' in byShop), 'already ticked items are left alone');
ok(new Set(m.map((x) => x.line)).size === m.length, 'each receipt line used once');
eq(matchReceipt([], shopping), [], 'empty receipt');
eq(matchReceipt(receipt, []), [], 'empty list');
eq(matchReceipt([{ name: 'Bread', quantity: 1 }, { name: 'Bread rolls', quantity: 1 }], [{ id: 'a', name: 'Bread', checked: false }]).length, 1, 'one list item, two candidate lines → one match');

eq(toListItems([{ name: 'Hovis bread', quantity: 2 }, { name: 'Free range eggs', quantity: 1 }]), [{ name: 'Hovis bread', quantity: '2', category: 'bakery' }, { name: 'Free range eggs', quantity: '', category: 'dairy' }], 'list items');
eq(listNameFor('Morrisons', new Date(2026, 11, 24)), 'Morrisons 24 Dec', 'list name');
eq(listNameFor('', new Date(2026, 11, 24)), 'Receipt 24 Dec', 'list name without store');
eq(gbp(3997), '£39.97', 'gbp');
eq(fitSize(3024, 4032), { w: 1200, h: 1600 }, 'big photo shrunk to 1600');
eq(fitSize(800, 600), { w: 800, h: 600 }, 'small photo not enlarged');
eq(fitSize(0, 10), { w: 0, h: 0 }, 'bad size');

// 0.99.3 saved receipts
const R1 = normaliseReceipt({ store: '  Morrisons  ', date: '2026-12-24', totalPence: 3997, spendId: '22222222-2222-4222-8222-222222222222',
  items: [{ name: 'Hovis bread', quantity: 2, pence: 278 }, { name: '', quantity: 1 }, { name: 'Eggs', quantity: 500, pence: -5 }, 'junk'] });
eq(R1, { store: 'Morrisons', date: '2026-12-24', totalPence: 3997, items: [{ name: 'Hovis bread', quantity: 2, pence: 278 }, { name: 'Eggs', quantity: 1, pence: null }], spendId: '22222222-2222-4222-8222-222222222222' }, 'normaliseReceipt cleans');
ok(normaliseReceipt({ store: 'x', date: '24/12/2026' }) === null && normaliseReceipt(null) === null, 'normaliseReceipt: bad date / junk → null');
eq(normaliseReceipt({ date: '2026-12-01', items: Array.from({ length: 90 }, (_, i) => ({ name: `i${i}` })) }).items.length, 80, 'normaliseReceipt: 80 items max');
eq(receiptTotal({ totalPence: null, items: [{ pence: 100 }, { pence: null }, { pence: 250 }] }), 350, 'receiptTotal falls back to the item sum');
eq(receiptTotal({ totalPence: null, items: [{ pence: null }] }), null, 'receiptTotal unknown');
const RS = [{ id: 'a', date: '2026-11-30', totalPence: 1000, items: [], createdAt: '1' }, { id: 'b', date: '2026-12-24', totalPence: 3997, items: [], createdAt: '1' }, { id: 'c', date: '2026-12-24', totalPence: 500, items: [], createdAt: '2' }];
eq(sortReceipts(RS).map((r) => r.id), ['c', 'b', 'a'], 'newest first (same day: latest saved first)');
const MS = receiptMonths(RS);
eq(MS.map((m) => [m.key, m.label, m.count, m.total]), [['2026-12', 'December 2026', 2, 4497], ['2026-11', 'November 2026', 1, 1000]], 'grouped by month with totals');
// sync mapping round trip
ok(SYNC_COLLECTIONS.includes('receipts') && tableFor('receipts') === 'receipts' && colFor('receipts') === 'receipts', 'receipts is a synced collection');
const item = { id: '33333333-3333-4333-8333-333333333333', ...R1, createdAt: '2026-12-24T10:00:00.000Z', updatedAt: '2026-12-24T10:00:00.000Z' };
const row = toRow('receipts', item, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { circleId: '99999999-9999-4999-8999-999999999999' });
ok(row.store === 'Morrisons' && row.day === '2026-12-24' && row.total_pence === 3997 && row.spend_id === item.spendId && !('circle_id' in row), 'toRow: private, never a circle_id');
eq(row.items, [{ n: 'Hovis bread', q: 2, p: 278 }, { n: 'Eggs', q: 1, p: null }], 'toRow: compact items');
const back = fromRow('receipts', { ...row, synced_at: '2026-12-24T10:00:01Z' });
eq([back.store, back.date, back.totalPence, back.items, back.spendId], [R1.store, R1.date, R1.totalPence, R1.items, R1.spendId], 'fromRow gives the same receipt back');
eq(toRow('receipts', { ...item, spendId: 'not-a-uuid' }, 'u', {}).spend_id, null, 'toRow: bad spend id → null');

// server side cleaning (TypeScript; needs node --experimental-strip-types)
try {
  const r = await import('../supabase/functions/assistant/receipt.ts');
  const s = r.sanitizeReceipt({ is_receipt: true, store: 'Morrisons', total: '£39.97', items: [
    { name: 'hovis bread', quantity: 2, amount: 2.78 }, { name: 'BALANCE BEFORE DEDUCTIONS', amount: 39.97 }, { name: 'Visa debit payment' }, { name: 'PAN ************4081' },
    { name: 'David.Gallop@morrisonsplc.co.uk' }, { name: 'x' }, { name: '12345678' }, { name: 'Eggs', quantity: 0, amount: -1 }, { name: 'Milk', quantity: 150, amount: 99999 }] });
  eq(s.items.map((i) => i.name), ['Hovis bread', 'Eggs', 'Milk'], 'server: only products kept, capitalised');
  eq([s.items[1].quantity, s.items[1].pence, s.items[2].quantity, s.items[2].pence], [1, null, 1, null], 'server: bad quantities/amounts ignored');
  eq([s.store, s.totalPence, s.isReceipt], ['Morrisons', 3997, true], 'server: store + total');
  eq(r.sanitizeReceipt({ is_receipt: false, items: [{ name: 'Bread' }], total: 5 }), { isReceipt: false, store: '', totalPence: null, items: [] }, 'server: not a receipt → nothing');
  eq(r.sanitizeReceipt(null).items, [], 'server: junk');
  eq(r.sanitizeReceipt({ is_receipt: true, store: 'a@b.com', items: Array.from({ length: 120 }, (_, i) => ({ name: `Item ${i}` })) }).items.length, 80, 'server: capped at 80 items');
  eq(r.sanitizeReceipt({ is_receipt: true, store: 'a@b.com', items: [] }).store, '', 'server: private-looking store dropped');
  ok(r.parseReceiptJson('```json\n{"is_receipt":true,"items":[]}\n```')?.is_receipt === true, 'server: fenced JSON');
  ok(r.parseReceiptJson('nope') === null, 'server: no JSON');
  ok(r.checkImage('A'.repeat(300), 'image/jpeg')?.data.length === 300, 'server: image ok');
  ok(r.checkImage('data:image/jpeg;base64,' + 'A'.repeat(300), 'image/jpeg')?.data.length === 300, 'server: data URL prefix stripped');
  ok(r.checkImage('A'.repeat(300), 'image/gif') === null && r.checkImage('A'.repeat(50), 'image/jpeg') === null && r.checkImage('A<script>'.repeat(50), 'image/png') === null, 'server: bad images refused');
} catch (e) { if (!/Unknown file extension|ERR_UNKNOWN_FILE_EXTENSION/.test(String(e))) { fail++; console.log('FAIL server import', e.message); } else console.log('(server checks skipped: run with --experimental-strip-types)'); }

console.log(`receipt_logic: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
