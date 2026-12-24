/* ==========================================================================
   Hivora — 0.99.4 Kitchen stock: pure logic (no DOM, no network; tests/stock_logic_test.mjs)
   A stock item is a household record { kind: 'stock', title: name, count: 0–999, cat: aisle }.
   Ticking a shopping item off adds it here ("Oreos 2 packs" → Oreos +2). At 0 it moves to "Run out".
   ========================================================================== */
import { qtyCount, guessCategory, SHOP_CATEGORY_KEYS, SHOP_CATEGORIES } from './shopping-logic.js';
import { nameKey } from './shoplists-logic.js';

export const MAX_STOCK = 999;
export const MAX_STOCK_ITEMS = 300;
const clampN = (n) => Math.max(0, Math.min(MAX_STOCK, Math.round(Number(n) || 0)));

/** The stock item matching a name ("Oreos" = "oreos" = "Oreo's"), or null. */
export function findStock(stock, name) {
  const k = nameKey(name); if (!k) return null;
  return (stock || []).find((s) => s && s.kind === 'stock' && nameKey(s.title) === k) || null;
}

/**
 * What ticking off a shopping item does to stock: { update: { id, count } } for an item already there,
 * or { create: { kind, title, count, cat } } for a new one. null when there's nothing to add.
 */
export function boughtChange(stock, item) {
  const name = String(item && item.name || '').trim(); if (!name) return null;
  const n = qtyCount(item.quantity);
  const have = findStock(stock, name);
  if (have) return { update: { id: have.id, count: clampN((have.count || 0) + n) }, added: n };
  if ((stock || []).filter((s) => s && s.kind === 'stock').length >= MAX_STOCK_ITEMS) return null;
  const cat = SHOP_CATEGORY_KEYS.includes(item.category) ? item.category : guessCategory(name);
  return { create: { kind: 'stock', title: name.slice(0, 80), text: '', count: clampN(n), cat }, added: n };
}

/** + / − on a stock item. Never below 0 or above 999. */
export const stepStock = (count, delta) => clampN((count || 0) + delta);

/** In the kitchen (count > 0) by aisle, then Run out (count 0), each A–Z. */
export function stockGroups(stock) {
  const items = (stock || []).filter((s) => s && s.kind === 'stock');
  const byName = (a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' });
  const have = items.filter((s) => s.count > 0), out = items.filter((s) => !(s.count > 0)).sort(byName);
  const aisles = SHOP_CATEGORIES.map((c) => ({ key: c.key, label: c.label, color: c.color, items: have.filter((s) => (SHOP_CATEGORY_KEYS.includes(s.cat) ? s.cat : 'other') === c.key).sort(byName) }))
    .filter((g) => g.items.length);
  return { aisles, out, inCount: have.length, outCount: out.length };
}

/** A stock record as household storage (≤ 500 characters): {"n": count, "c": aisle}. */
export const stockJson = (item) => ({ n: clampN(item.count), c: SHOP_CATEGORY_KEYS.includes(item.cat) ? item.cat : 'other' });
export function stockFromJson(j) {
  return { count: clampN(j && j.n), cat: SHOP_CATEGORY_KEYS.includes(j && j.c) ? j.c : 'other' };
}

/* ---------------- 0.100.1: add earlier shopping to the kitchen ---------------- */
/**
 * Things you've already bought that aren't in the kitchen yet: items ticked off on your shopping lists (still there), and
 * lines on receipts you saved in the last `days` days. The same thing from both (a receipt ticks the list too) counts
 * once, with the bigger amount. Anything already in the kitchen (in stock or run out) is left out.
 * → [{ key, name, count, cat, from: 'list' | 'receipt' | 'both' }], A–Z.
 */
export function pastShopping({ shopping = [], receipts = [], stock = [], today = '', days = 30 } = {}) {
  const have = new Set((stock || []).filter((s) => s && s.kind === 'stock').map((s) => nameKey(s.title)));
  const since = today ? addDaysYmd(today, -days) : '';
  const out = new Map();
  const put = (name, n, cat, from) => {
    name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80); const key = nameKey(name);
    if (!key || have.has(key)) return;
    const c = clampN(Math.max(1, n));
    const was = out.get(key);
    if (!was) { out.set(key, { key, name, count: c, cat: SHOP_CATEGORY_KEYS.includes(cat) ? cat : guessCategory(name), from }); return; }
    was.count = Math.max(was.count, c); if (was.from !== from) was.from = 'both';
  };
  for (const i of shopping || []) if (i && i.checked && i.name) put(i.name, qtyCount(i.quantity), i.category, 'list');
  for (const r of receipts || []) {
    if (!r || r.invalid || !Array.isArray(r.items) || (since && !(r.date >= since)) || (today && r.date > today)) continue;
    for (const it of r.items) if (it && it.name) put(it.name, Number.isInteger(it.quantity) ? it.quantity : 1, '', 'receipt');
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
}
function addDaysYmd(ymd, n) {
  const d = new Date(`${ymd}T12:00:00Z`); if (Number.isNaN(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
}
