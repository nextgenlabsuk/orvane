/* ==========================================================================
   Hivora — 0.99.2 receipt scan: pure logic (no DOM, no network; tests/receipt_logic_test.mjs)
   Matches what a receipt says you bought against what's waiting on the shopping list.
   ========================================================================== */
import { guessCategory } from './shopping-logic.js';

// Words that say nothing about WHICH product it is (shop own-brand letters, pack words, sizes, flavours of packaging).
const NOISE = new Set(['m', 'tesco', 'asda', 'sainsburys', 'morrisons', 'aldi', 'lidl', 'coop', 'the', 'and', 'with', 'of', 'a', 'pack', 'packs', 'x', 'large', 'small', 'medium', 'original', 'classic', 'twin', 'value', 'essential', 'essentials', 'finest', 'best', 'free', 'range', 'fresh', 'own', 'brand']);
const singular = (w) => (w.length > 4 && w.endsWith('ies') ? `${w.slice(0, -3)}y` : w.length > 3 && /(ches|shes|xes|ses)$/.test(w) ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
/** The words that identify a product: lower case, singular, no apostrophes, no noise, no numbers. */
export function keyWords(name) {
  return String(name || '').toLowerCase().replace(/['’]/g, '').replace(/&/g, ' and ').split(/[^a-z0-9]+/)
    .filter((w) => w && !/^\d/.test(w)).map(singular).filter((w) => !NOISE.has(w) && w.length >= 2);
}

/** How well a list item ("Oreos") fits a receipt line ("Oreo original twin"), 0–1. Every word of the list item has to be
 *  on the receipt line, so short list names ("milk") match fuller receipt names; lines that say little else score higher. */
export function fit(listName, receiptName) {
  const want = keyWords(listName), have = keyWords(receiptName);
  if (!want.length || !have.length) return 0;
  const hs = new Set(have);
  if (!want.every((w) => hs.has(w) || have.some((h) => h.length >= 5 && w.length >= 5 && (h.startsWith(w) || w.startsWith(h))))) return 0;
  return want.length / Math.max(want.length, have.length) * 0.5 + 0.5;
}

/**
 * Pair each receipt line with at most one unticked shopping item, best fits first.
 * @returns {Array<{ line: number, shopId: string, shopName: string }>}
 */
export function matchReceipt(items, shopping) {
  const open = (shopping || []).filter((s) => s && !s.checked && s.name);
  const pairs = [];
  (items || []).forEach((it, line) => open.forEach((s) => { const f = fit(s.name, it.name); if (f > 0) pairs.push({ line, shopId: s.id, shopName: s.name, f }); }));
  pairs.sort((a, b) => b.f - a.f || a.line - b.line);
  const usedLine = new Set(), usedShop = new Set(), out = [];
  pairs.forEach((p) => { if (usedLine.has(p.line) || usedShop.has(p.shopId)) return; usedLine.add(p.line); usedShop.add(p.shopId); out.push({ line: p.line, shopId: p.shopId, shopName: p.shopName }); });
  return out.sort((a, b) => a.line - b.line);
}

/** Receipt lines as saved-list items: "2" for a count of 2, aisle guessed from the name. */
export const toListItems = (items) => (items || []).map((it) => ({ name: String(it.name || '').slice(0, 80), quantity: it.quantity > 1 ? String(it.quantity) : '', category: guessCategory(it.name) }));

/** "Morrisons 24 Dec" (or "Receipt 24 Dec") as the default name for a saved list. */
export function listNameFor(store, date = new Date()) {
  const d = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return `${String(store || '').trim() || 'Receipt'} ${d}`.slice(0, 60);
}

/** £39.97 */
export const gbp = (p) => `£${(Number(p || 0) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Size to shrink a photo to before sending: longest side at most `max` px, never enlarged. */
export function fitSize(w, h, max = 1600) {
  if (!(w > 0) || !(h > 0)) return { w: 0, h: 0 };
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.round(w * s), h: Math.round(h * s) };
}

/* ---- 0.99.3: saved receipts (synced collection `receipts`, private to the person who scanned it) ---- */
export const RECEIPT_LIMITS = { store: 40, items: 80, itemName: 60 };
const isDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
const intIn = (v, lo, hi) => (Number.isInteger(v) && v >= lo && v <= hi ? v : null);
const txt = (v, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : '');
/** A saved receipt, checked: { store, date, totalPence|null, items: [{ name, quantity, pence|null }], spendId } or null. */
export function normaliseReceipt(r) {
  if (!r || typeof r !== 'object' || !isDay(r.date)) return null;
  const items = [];
  (Array.isArray(r.items) ? r.items : []).forEach((it) => {
    if (items.length >= RECEIPT_LIMITS.items || !it || typeof it !== 'object') return;
    const name = txt(it.name, RECEIPT_LIMITS.itemName); if (!name) return;
    items.push({ name, quantity: intIn(it.quantity, 1, 99) ?? 1, pence: intIn(it.pence, 0, 1000000) });
  });
  return { store: txt(r.store, RECEIPT_LIMITS.store), date: r.date, totalPence: intIn(r.totalPence, 0, 1000000), items, spendId: typeof r.spendId === 'string' ? r.spendId.slice(0, 64) : '' };
}
/** Newest first (by day, then when it was saved). */
export const sortReceipts = (list) => (list || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
/** What a receipt cost: its total, else the sum of its item amounts (null when neither is known). */
export function receiptTotal(r) {
  if (r && Number.isInteger(r.totalPence)) return r.totalPence;
  const ps = (r && r.items || []).map((i) => i.pence).filter((p) => Number.isInteger(p));
  return ps.length ? ps.reduce((a, b) => a + b, 0) : null;
}
/** Receipts grouped by calendar month, newest month first: [{ key: '2026-12', label: 'December 2026', total, count, list }]. */
export function receiptMonths(list) {
  const by = new Map();
  sortReceipts(list).forEach((r) => { const k = String(r.date).slice(0, 7); if (!by.has(k)) by.set(k, []); by.get(k).push(r); });
  return [...by.entries()].map(([key, rs]) => {
    const [y, m] = key.split('-').map(Number);
    return { key, label: new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }), count: rs.length, total: rs.reduce((a, r) => a + (receiptTotal(r) || 0), 0), list: rs };
  });
}
