/* ==========================================================================
   Hivora — 0.100.3 Find duplicates: pure logic (no DOM; tests/duplicates_logic_test.mjs)
   Looks through what you (and a partner) have for things that are there twice, so you can delete one:
   repeating bills set up twice (e.g. once by each of you), the same one-off bill twice, pay added twice, the same thing
   twice on the shopping list, and the same task, event, reminder, chore, key date, note or kitchen item twice.
   Names match whatever the case, spaces, apostrophes or plural ("Phones" = "phone's").
   ========================================================================== */
import { nameKey } from './shoplists-logic.js';

const KIND_LABEL = { bill: 'Bills', pay: 'Pay', shopping: 'Shopping list', task: 'Tasks', event: 'Calendar', reminder: 'Reminders',
  chore: 'Chores', date: 'Key dates', note: 'Notes', stock: 'In the kitchen' };
export const DUP_ORDER = Object.keys(KIND_LABEL);
export const dupLabel = (k) => KIND_LABEL[k] || 'Other';

const live = (x) => x && !x.invalid;
let ME = '';
/** Whose copy: 'me' for mine (with or without my id on it), else the partner's id. */
const owner = (x) => (x && x.ownerId && x.ownerId !== ME ? x.ownerId : 'me');
function groupBy(list, keyOf) {
  const m = new Map();
  for (const x of list) { const k = keyOf(x); if (!k) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return [...m.values()].filter((g) => g.length > 1);
}
/** Oldest first: the one added first is suggested as the one to keep. */
const byAge = (a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || String(a.id).localeCompare(String(b.id));

/**
 * → [{ key, kind, title, items: [{ col, id, item, series? }] }], each group 2+ items, oldest first.
 * A repeating bill counts as one "series" per person: each copy is that person's latest record of it (deleting a copy
 * stops that person's repeat and keeps what's already been paid; see stopSeries).
 */
export function findDuplicates(state, me = '') {
  ME = me || ''; const S = state || {}, out = [];
  const add = (kind, groups, title, series = false) => groups.forEach((g) => {
    const items = g.slice().sort(byAge).map((x) => ({ col: x.__col, id: x.id, item: x, ...(series ? { series: true } : {}) }));
    out.push({ key: `${kind}:${items.map((i) => i.id).join(',')}`, kind, title: title(g[0]), items });
  });
  const tag = (col, list) => (list || []).filter(live).map((x) => Object.assign(Object.create(null), x, { __col: col }));

  // Bills. Repeating: one copy per person (their latest record); 2+ people with the same bill = duplicate.
  const bills = tag('reminders', (S.reminders || []).filter((r) => r && r.kind === 'bill' && r.date));
  const rep = bills.filter((b) => ['weekly', 'monthly', 'yearly'].includes(b.repeat));
  const latest = new Map();
  for (const b of rep) { const k = `${nameKey(b.title)}|${b.repeat}|${owner(b)}`; const cur = latest.get(k); if (!cur || b.date > cur.date) latest.set(k, b); }
  add('bill', groupBy([...latest.values()], (b) => nameKey(b.title) && `${nameKey(b.title)}|${b.repeat}`), (b) => b.title, true);
  // the same bill twice on the same day (one-off or repeating, not paid yet)
  add('bill', groupBy(bills.filter((b) => !b.done), (b) => nameKey(b.title) && `${nameKey(b.title)}|${b.date}`), (b) => b.title);

  const hh = (S.household || []).filter(live);
  add('pay', groupBy(tag('household', hh.filter((h) => h.kind === 'income')), (h) => nameKey(h.title) && `${nameKey(h.title)}|${h.freq || ''}`), (h) => h.title);
  add('shopping', groupBy(tag('shopping', (S.shopping || []).filter((i) => i && !i.checked)), (i) => nameKey(i.name)), (i) => i.name);
  add('task', groupBy(tag('tasks', (S.tasks || []).filter((t) => t && !t.completed)), (t) => nameKey(t.title) && `${nameKey(t.title)}|${t.date || ''}`), (t) => t.title);
  add('event', groupBy(tag('reminders', (S.reminders || []).filter((r) => r && r.kind === 'event')), (r) => nameKey(r.title) && `${nameKey(r.title)}|${r.date}|${r.time || ''}`), (r) => r.title);
  add('reminder', groupBy(tag('reminders', (S.reminders || []).filter((r) => r && r.kind !== 'event' && r.kind !== 'bill' && !r.done)), (r) => nameKey(r.title) && `${nameKey(r.title)}|${r.date || ''}|${r.time || ''}`), (r) => r.title);
  for (const k of ['chore', 'date', 'note', 'stock']) add(k, groupBy(tag('household', hh.filter((h) => h.kind === k)), (h) => nameKey(h.title)), (h) => h.title);

  // a bill listed both as a repeating copy and as a same-day pair is one problem: keep the repeating view
  const seen = new Set(), res = [];
  for (const g of out) { const ids = g.items.map((i) => i.id).sort().join(','); if (seen.has(ids)) continue; seen.add(ids); res.push(g); }
  return res.sort((a, b) => DUP_ORDER.indexOf(a.kind) - DUP_ORDER.indexOf(b.kind) || a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }));
}

/** Count for a badge, e.g. in Money: only the kinds given (default all). */
export const duplicateCount = (state, kinds, me = '') => findDuplicates(state, me).filter((g) => !kinds || kinds.includes(g.kind)).length;

/**
 * Removing one person's copy of a repeating bill: delete the records not paid yet, and stop the repeat on the paid
 * ones (they stay as history, so last month's figures don't change). → { remove: [ids], stop: [ids] }
 */
export function stopSeries(reminders, bill, me = '') {
  ME = me || ''; const k = `${nameKey(bill.title)}|${bill.repeat}|${owner(bill)}`, remove = [], stop = [];
  for (const r of reminders || []) {
    if (!r || r.kind !== 'bill' || `${nameKey(r.title)}|${r.repeat}|${owner(r)}` !== k) continue;
    (r.done ? stop : remove).push(r.id);
  }
  return { remove, stop };
}
