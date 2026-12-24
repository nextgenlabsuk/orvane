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
