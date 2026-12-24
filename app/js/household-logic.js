/* ==========================================================================
   Hivora — household logic (pure: no DOM, no network; unit-tested in tests/household_logic_test.mjs)
   Three kinds of record share the existing `household_info` table (category = kind):
     note   label = title, value = the note text
     date   label = title, value = JSON {d: date, r: repeat, t: note}
     chore  label = title, value = JSON {e: every, u: due, l: last done, x: done(1), t: note}
   ========================================================================== */

import { SHOP_CATEGORY_KEYS } from './shopping-logic.js';

export const KINDS = ['note', 'date', 'chore', 'amount', 'budget', 'spend', 'income', 'balance', 'stock'];   // 0.99.4 stock: Kitchen stock, label = item, value = {n: how many, c: aisle}   // 0.72.0 balance: the bank balance you typed (private, never shared)
export const INCOME_FREQ = ['monthly', 'fourweekly', 'fortnightly', 'weekly', 'once'];
export const SPEND_CATS = ['food', 'bills', 'transport', 'home', 'kids', 'fun', 'health', 'other'];
export const DATE_REPEATS = [['', 'Doesn’t repeat'], ['yearly', 'Every year'], ['monthly', 'Every month']];
export const CHORE_EVERY = [['', 'Just once'], ['daily', 'Every day'], ['weekly', 'Every week'], ['fortnightly', 'Every 2 weeks'], ['monthly', 'Every month']];
export const NOTE_STARTERS = ['Bin day', 'Wifi', 'Meter readings', 'Handy numbers'];
export const LIMITS = { title: 80, value: 500 };

const pad = (n) => String(n).padStart(2, '0');
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && toStr(parse(s)) === s;
export const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const toStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return toStr(d); };
/** Add months, clamping the day (31 Jan + 1 month = 28/29 Feb). */
export const addMonths = (s, n) => {
  const d = parse(s); const day = d.getDate();
  d.setDate(1); d.setMonth(d.getMonth() + n);
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, last)); return toStr(d);
};
const utc = (s) => { const d = parse(s); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);

const clean = (s, max) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);

/* 0.69.0: received pay. A pay record keeps which of its payments have come in: got = { 'YYYY-MM-DD' (the payment's
   date): { p: pence that arrived (0 = didn't come), d: the day it arrived } }, and gotTo = every payment on or before this
   date is settled (older receipts are folded into it so the record stays small). Stored on the pay row itself, so it
   syncs and is shared with a partner along with the pay, and goes when the pay is deleted. */
export const MAX_GOT = 10;
/** An ISO timestamp (e.g. 2026-12-16T08:30:00.000Z). */
export const isStamp = (s) => typeof s === 'string' && s.length <= 30 && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?Z$/.test(s);
export function cleanGot(got, gotTo) {
  const out = {}, keys = got && typeof got === 'object' && !Array.isArray(got) ? Object.keys(got).filter(isDate).sort() : [];
  for (const k of keys) {
    const g = got[k]; const pp = g && typeof g === 'object' ? g.p : NaN;
    if (!Number.isInteger(pp) || pp < 0 || pp > 99999999) continue;
    out[k] = { p: pp, d: isDate(g.d) ? g.d : k, ...(isStamp(g.t) ? { t: g.t } : {}) };   // 0.72.0: t = when it was confirmed
  }
  let to = isDate(gotTo) ? gotTo : '';
  const ks = Object.keys(out).sort();
  while (ks.length > MAX_GOT) { const k = ks.shift(); const g = out[k]; delete out[k]; if (g.p > 0 && (!to || k > to)) to = k; }
  return { got: out, gotTo: to };
}
const gotJson = (item) => {
  const c = cleanGot(item.got, item.gotTo), r = {};
  for (const k of Object.keys(c.got)) { const g = c.got[k]; r[k] = g.t ? [g.p, g.d, g.t.slice(0, 16)] : g.d === k ? [g.p] : [g.p, g.d]; }   // t kept to the minute
  return { ...(Object.keys(r).length ? { r } : {}), ...(c.gotTo ? { c: c.gotTo } : {}) };
};
const gotFrom = (j) => {
  const raw = {};
  if (j && j.r && typeof j.r === 'object' && !Array.isArray(j.r)) for (const k of Object.keys(j.r)) { const v = j.r[k]; if (Array.isArray(v)) raw[k] = { p: v[0], d: v[1], t: typeof v[2] === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(v[2]) ? `${v[2]}:00.000Z` : undefined }; }
  const c = cleanGot(raw, j && j.c);
  return { ...(Object.keys(c.got).length ? { got: c.got } : {}), ...(c.gotTo ? { gotTo: c.gotTo } : {}) };
};

/* 0.72.0: the bank balance you typed. pence (may be negative: overdrawn), at = when you typed it (ISO), day = that day,
   unpaid = ids of bills due by that day that were still unpaid then (so ticking one later takes it off). Private: never shared. */
export const MAX_UNPAID = 12;
export function cleanBalance(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const pence = raw.pence;
  if (!Number.isInteger(pence) || Math.abs(pence) > 99999999 || !isStamp(raw.at) || !isDate(raw.day)) return null;
  const ids = (l) => (Array.isArray(l) ? [...new Set(l.filter((x) => typeof x === 'string' && x.length > 0 && x.length <= 40))].slice(0, MAX_UNPAID) : []);
  return { pence, at: raw.at, day: raw.day, unpaid: ids(raw.unpaid), ahead: ids(raw.ahead) };
}
const balanceJson = (item) => {
  const c = cleanBalance(item) || { pence: 0, at: '1970-01-01T00:00:00.000Z', day: '1970-01-01', unpaid: [], ahead: [] };
  const u = [...c.unpaid], p = [...c.ahead];
  const make = () => ({ a: c.pence, t: c.at, d: c.day, ...(u.length ? { u } : {}), ...(p.length ? { p } : {}) });
  while (JSON.stringify(make()).length > LIMITS.value && (p.length || u.length)) (p.length >= u.length ? p : u).pop();   // stay under 500 characters
  return make();
};

/* ---- storage form ⇄ cloud row ---- */
const stockCount = (n) => (Number.isInteger(n) ? Math.max(0, Math.min(999, n)) : 0);
const stockCat = (c) => (SHOP_CATEGORY_KEYS.includes(c) ? c : 'other');
export function encode(item) {
  if (item.kind === 'note') return clean(item.text, LIMITS.value);
  if (item.kind === 'stock') return JSON.stringify({ n: stockCount(item.count), c: stockCat(item.cat) });
  if (item.kind === 'amount' && (item.dd || (item.bc && item.bc !== 'bills' && SPEND_CATS.includes(item.bc)))) {   // 0.48.0: dd = paid by direct debit (ticks itself on the due date)
    return JSON.stringify({ a: Number.isInteger(item.pence) ? item.pence : 0, ...(item.dd ? { dd: 1 } : {}), ...(item.bc && item.bc !== 'bills' && SPEND_CATS.includes(item.bc) ? { c: item.bc } : {}) });   // 0.53.0: c = budget category
  }
  if (item.kind === 'amount' || item.kind === 'budget') return JSON.stringify({ a: Number.isInteger(item.pence) ? item.pence : 0 });   // pence; amount: title = a bill's id, budget: title = the spending category
  if (item.kind === 'balance') return JSON.stringify(balanceJson(item));   // 0.72.0
  if (item.kind === 'income') {   // a pay: pence, how often, one pay date to count from, and (0.69.0) which payments came in
    const base = { a: Number.isInteger(item.pence) ? item.pence : 0, f: item.freq || 'monthly', d: item.date || '' };
    let g = gotJson(item), s = JSON.stringify({ ...base, ...g });
    // never past the 500-character limit: fold the oldest receipts into "settled up to"
    for (let n = MAX_GOT - 1; s.length > LIMITS.value && n >= 0; n--) {
      const keys = Object.keys(item.got || {}).filter(isDate).sort(), keep = {}; let to = isDate(item.gotTo) ? item.gotTo : '';
      keys.forEach((k, i) => { if (i >= keys.length - n) keep[k] = item.got[k]; else if (item.got[k] && item.got[k].p > 0 && (!to || k > to)) to = k; });
      g = gotJson({ got: keep, gotTo: to }); s = JSON.stringify({ ...base, ...g });
    }
    return s;
  }
  if (item.kind === 'spend') return JSON.stringify({ a: Number.isInteger(item.pence) ? item.pence : 0, d: item.date || '', c: item.cat || 'other' });   // a bill's amount in pence; the title is the bill's id
  const o = item.kind === 'date'
    ? { d: item.date || '', r: item.repeat || '' }
    : { e: item.every || '', u: item.due || '', l: item.lastDone || '', x: item.done ? 1 : 0 };
  let t = clean(item.text, 300);
  let s = JSON.stringify({ ...o, t });
  while (s.length > LIMITS.value && t) { t = t.slice(0, Math.max(0, t.length - 20)); s = JSON.stringify({ ...o, t }); }
  return s;
}
export function decode(kind, value) {
  if (kind === 'note') return { text: clean(value, LIMITS.value) };
  if (kind === 'stock') { try { const j = JSON.parse(value); return { text: '', count: stockCount(j && j.n), cat: stockCat(j && j.c) }; } catch (_) { return { text: '', count: 0, cat: 'other' }; } }
  if (kind === 'balance') { try { const j = JSON.parse(value); const c = cleanBalance({ pence: j && j.a, at: j && j.t, day: j && j.d, unpaid: j && j.u, ahead: j && j.p }); return c || { pence: 0, at: '', day: '', unpaid: [], ahead: [] }; } catch (_) { return { pence: 0, at: '', day: '', unpaid: [], ahead: [] }; } }
  if (kind === 'income') { try { const j = JSON.parse(value); return { pence: Number.isInteger(j && j.a) && j.a >= 0 && j.a <= 99999999 ? j.a : 0, freq: INCOME_FREQ.includes(j && j.f) ? j.f : 'monthly', date: isDate(j && j.d) ? j.d : '', ...gotFrom(j) }; } catch (_) { return { pence: 0, freq: 'monthly', date: '' }; } }
  if (kind === 'spend') { try { const j = JSON.parse(value); return { pence: Number.isInteger(j && j.a) && j.a >= 0 && j.a <= 99999999 ? j.a : 0, date: isDate(j && j.d) ? j.d : '', cat: SPEND_CATS.includes(j && j.c) ? j.c : 'other' }; } catch (_) { return { pence: 0, date: '', cat: 'other' }; } }
  if (kind === 'amount' || kind === 'budget') { try { const j = JSON.parse(value); return { pence: Number.isInteger(j && j.a) && j.a >= 0 && j.a <= 99999999 ? j.a : 0, ...(kind === 'amount' && j && (j.dd === 1 || j.dd === true) ? { dd: true } : {}), ...(kind === 'amount' && j && j.c !== 'bills' && SPEND_CATS.includes(j.c) ? { bc: j.c } : {}) }; } catch (_) { return { pence: 0 }; } }
  let o = {};
  try { const j = JSON.parse(value); if (j && typeof j === 'object') o = j; } catch (_) { /* a hand-edited row: show it as a note rather than lose it */ return { text: clean(value, 300) }; }
  const text = clean(o.t, 300);
  if (kind === 'date') return { date: isDate(o.d) ? o.d : '', repeat: ['yearly', 'monthly'].includes(o.r) ? o.r : '', text };
  return { every: CHORE_EVERY.some(([k]) => k === o.e) ? o.e : '', due: isDate(o.u) ? o.u : '', lastDone: isDate(o.l) ? o.l : '', done: o.x === 1 || o.x === true, text };
}
/** Clean any object into a valid household record (used when loading local data and pulling from the cloud). Returns null if unusable. */
export function normalise(raw) {
  if (!raw || typeof raw !== 'object' || !KINDS.includes(raw.kind)) return null;
  const title = clean(raw.title, LIMITS.title).replace(/\n/g, ' ');
  if (!title) return null;
  if (raw.kind === 'income') return Number.isInteger(raw.pence) && raw.pence > 0 && raw.pence <= 99999999 && isDate(raw.date) ? { kind: 'income', title, text: '', pence: raw.pence, freq: INCOME_FREQ.includes(raw.freq) ? raw.freq : 'monthly', date: raw.date, ...(() => { const c = cleanGot(raw.got, raw.gotTo); return { ...(Object.keys(c.got).length ? { got: c.got } : {}), ...(c.gotTo ? { gotTo: c.gotTo } : {}) }; })() } : null;
  if (raw.kind === 'stock') return { kind: 'stock', title, text: '', count: stockCount(raw.count), cat: stockCat(raw.cat) };
  if (raw.kind === 'balance') { const c = cleanBalance(raw); return c ? { kind: 'balance', title, text: '', ...c } : null; }
  if (raw.kind === 'spend') return Number.isInteger(raw.pence) && raw.pence > 0 && raw.pence <= 99999999 && isDate(raw.date) ? { kind: 'spend', title, text: '', pence: raw.pence, date: raw.date, cat: SPEND_CATS.includes(raw.cat) ? raw.cat : 'other' } : null;
  if (raw.kind === 'budget') return SPEND_CATS.includes(title) && Number.isInteger(raw.pence) && raw.pence > 0 && raw.pence <= 99999999 ? { kind: 'budget', title, text: '', pence: raw.pence } : null;
  if (raw.kind === 'amount') return Number.isInteger(raw.pence) && raw.pence >= 0 && raw.pence <= 99999999 ? { kind: 'amount', title, text: '', pence: raw.pence, ...(raw.dd === true ? { dd: true } : {}), ...(raw.bc !== 'bills' && SPEND_CATS.includes(raw.bc) ? { bc: raw.bc } : {}) } : null;
  const rec = { kind: raw.kind, title, text: clean(raw.text, raw.kind === 'note' ? LIMITS.value : 300) };
  if (raw.kind === 'date') { rec.date = isDate(raw.date) ? raw.date : ''; rec.repeat = ['yearly', 'monthly'].includes(raw.repeat) ? raw.repeat : ''; if (!rec.date) return null; }
  if (raw.kind === 'chore') {
    rec.every = CHORE_EVERY.some(([k]) => k === raw.every) ? raw.every : '';
    rec.due = isDate(raw.due) ? raw.due : ''; rec.lastDone = isDate(raw.lastDone) ? raw.lastDone : '';
    rec.done = raw.done === true && !rec.every;
  }
  return rec;
}

/* ---- dates ---- */
const lastDayOfMonth = (s) => { const d = parse(s); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); };
/** Does a key date (start `date`, repeat) happen on day `o`? Month-end days clamp (31st -> 28/29/30; 29 Feb -> 28 Feb).
 *  This is the exact twin of the SQL function dm_occurs_on(): keep them identical. */
export function occursOn(item, o) {
  if (!isDate(item.date) || !isDate(o) || o < item.date) return false;
  const dd = parse(item.date).getDate(), od = parse(o);
  if (item.repeat === 'yearly') return od.getMonth() === parse(item.date).getMonth() && od.getDate() === Math.min(dd, lastDayOfMonth(o));
  if (item.repeat === 'monthly') return od.getDate() === Math.min(dd, lastDayOfMonth(o));
  return o === item.date;
}

/** Next time a key date happens on or after `today` (repeats roll forward). '' if it has passed and doesn't repeat. */
export function nextOccurrence(item, today) {
  let d = item.date; if (!isDate(d)) return '';
  if (d >= today) return d;
  if (item.repeat === 'yearly') {
    const base = parse(d); let y = parse(today).getFullYear();
    for (let i = 0; i < 2; i++, y++) { const c = new Date(y, base.getMonth(), 1); c.setDate(Math.min(base.getDate(), new Date(y, base.getMonth() + 1, 0).getDate())); const s = toStr(c); if (s >= today) return s; }
  }
  if (item.repeat === 'monthly') {
    let guard = 0; while (d < today && guard++ < 2400) d = addMonths(item.date, monthsDiff(item.date, d) + 1);
    return d >= today ? d : '';
  }
  return '';
}
const monthsDiff = (a, b) => (parse(b).getFullYear() - parse(a).getFullYear()) * 12 + parse(b).getMonth() - parse(a).getMonth();
export function dateInfo(item, today) {
  const next = nextOccurrence(item, today);
  if (!next) return { next: '', days: null, state: 'past' };
  const days = daysBetween(today, next);
  return { next, days, state: days === 0 ? 'today' : days <= 7 ? 'soon' : 'later' };
}
export const sortDates = (items, today) => [...items].sort((a, b) => {
  const x = dateInfo(a, today), y = dateInfo(b, today);
  if (!x.next !== !y.next) return x.next ? -1 : 1;           // past one-offs last
  return (x.next || a.date).localeCompare(y.next || b.date) || a.title.localeCompare(b.title);
});

/* ---- chores ---- */
export function advance(due, every) {
  switch (every) { case 'daily': return addDays(due, 1); case 'weekly': return addDays(due, 7); case 'fortnightly': return addDays(due, 14); case 'monthly': return addMonths(due, 1); default: return ''; }
}
/** Mark a chore done today. Repeating chores roll their due date forward past today; one-offs become done. */
export function completeChore(chore, today) {
  if (!chore.every) return { done: true, lastDone: today };
  let next = chore.due && chore.due > today ? advance(chore.due, chore.every) : advance(chore.due || today, chore.every);
  let guard = 0; while (next && next <= today && guard++ < 1000) next = advance(next, chore.every);
  return { done: false, lastDone: today, due: next };
}
export function reopenChore(chore, prev) { return { done: false, lastDone: prev.lastDone || '', due: prev.due || chore.due || '' }; }
/** status: done | overdue | today | soon (next 2 days) | later | anytime (no date) */
export function choreStatus(chore, today) {
  if (chore.done) return { state: 'done', days: null };
  if (!chore.due) return { state: 'anytime', days: null };
  const days = daysBetween(today, chore.due);
  return { state: days < 0 ? 'overdue' : days === 0 ? 'today' : days <= 2 ? 'soon' : 'later', days };
}
const ORDER = { overdue: 0, today: 1, soon: 2, later: 3, anytime: 4, done: 5 };
export const sortChores = (items, today) => [...items].sort((a, b) => {
  const x = choreStatus(a, today), y = choreStatus(b, today);
  return ORDER[x.state] - ORDER[y.state] || (a.due || '9').localeCompare(b.due || '9') || a.title.localeCompare(b.title);
});

/* ---- labels ---- */
export function whenLabel(days) {
  if (days === null || days === undefined) return '';
  if (days === 0) return 'Today'; if (days === 1) return 'Tomorrow'; if (days === -1) return 'Yesterday';
  return days < 0 ? `${-days} days overdue` : `In ${days} days`;
}
export const everyLabel = (e) => (CHORE_EVERY.find(([k]) => k === e) || CHORE_EVERY[0])[1];

/* ---- overview ---- */
export function overview(items, today, shoppingLeft = 0) {
  const chores = items.filter((i) => i.kind === 'chore'), dates = items.filter((i) => i.kind === 'date'), notes = items.filter((i) => i.kind === 'note');
  const st = chores.map((c) => choreStatus(c, today).state);
  const upcoming = sortDates(dates, today).map((d) => ({ d, info: dateInfo(d, today) })).filter((x) => x.info.next);
  const nextDate = upcoming[0] || null;
  return {
    overdue: st.filter((s) => s === 'overdue').length,
    dueToday: st.filter((s) => s === 'today').length,
    open: st.filter((s) => s !== 'done').length,
    doneChores: st.filter((s) => s === 'done').length,
    datesSoon: upcoming.filter((x) => x.info.days <= 14).length,
    nextDate, notes: notes.length, shoppingLeft,
    empty: !items.length,
  };
}
