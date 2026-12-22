/* ==========================================================================
   Hivora — Search everything (0.91.0)
   The Search button in the header opens a sheet that looks through tasks, reminders (bills, appointments),
   shopping, household chores / dates / notes, and Settings. Everything stays on the phone: it searches what the
   app already has, nothing is sent anywhere. Tapping a result opens it with the app's own actions.
   ========================================================================== */
import { SETTINGS_INDEX } from './settings.js';

const PER_GROUP = 6;
const ALIAS = { weather: 'ai', data: 'privacy' };   // same merged-page links Settings uses
const norm = (v) => String(v == null ? '' : v).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim();

/** 0 = title starts with the query, 1 = a word in the title starts with it, 2 = it's somewhere in the title, 3 = only in the details. -1 = no match. */
export function score(q, title, extra = '') {
  const t = norm(title), x = norm(extra);
  if (!q) return -1;
  if (t.startsWith(q)) return 0;
  if (t.split(/[^a-z0-9£]+/).some((w) => w.startsWith(q))) return 1;
  if (t.includes(q)) return 2;
  if (x.includes(q)) return 3;
  return -1;
}

/** Pure: the grouped results for a query. state = Store.state. */
export function searchAll(state, query) {
  const q = norm(query);
  if (q.length < 2) return [];
  const st = state || {};
  const rank = (items) => items.filter((h) => h.s >= 0)
    .sort((a, b) => (a.done - b.done) || (a.s - b.s) || String(a.sort || '').localeCompare(String(b.sort || '')) || a.title.localeCompare(b.title));
  const KIND = { bill: 'Bill', event: 'Appointment', reminder: 'Reminder' };
  const groups = [
    { id: 'tasks', label: 'Tasks', items: rank((st.tasks || []).map((t) => ({ id: t.id, action: 'edit-task', icon: 'list', title: t.title || '',
      sub: [t.completed ? 'Done' : 'Task', t.date].filter(Boolean).join(' · '), done: t.completed ? 1 : 0, sort: t.date, s: score(q, t.title) }))) },
    { id: 'reminders', label: 'Reminders, bills and appointments', items: rank((st.reminders || []).map((r) => ({ id: r.id, action: 'edit-reminder',
      icon: r.kind === 'bill' ? 'receipt' : r.kind === 'event' ? 'calendar' : 'bell', title: r.title || '',
      sub: [r.done ? 'Done' : (KIND[r.kind] || 'Reminder'), r.date, r.time].filter(Boolean).join(' · '), done: r.done ? 1 : 0, sort: r.date,
      s: score(q, r.title, [r.note, r.location, r.organisation].join(' ')) }))) },
    { id: 'shopping', label: 'Shopping', items: rank((st.shopping || []).map((i) => ({ id: i.id, action: 'open-shopping', icon: 'basket', title: i.name || '',
      sub: i.checked ? 'Ticked off' : 'On your list', done: i.checked ? 1 : 0, s: score(q, i.name, i.quantity) }))) },
    { id: 'household', label: 'Household', items: rank((st.household || []).filter((h) => ['chore', 'date', 'note'].includes(h.kind)).map((h) => ({ id: h.id,
      action: 'hh-edit', icon: h.kind === 'chore' ? 'home' : h.kind === 'date' ? 'calendar' : 'pencil', title: h.title || '',
      sub: { chore: 'Chore', date: 'Key date', note: 'Home note' }[h.kind], done: 0, s: score(q, h.title, h.text) }))) },
    { id: 'settings', label: 'Settings', items: rank(SETTINGS_INDEX.map(([page, label, kw]) => ({ id: `${page}:${label}`, href: `#/more/${ALIAS[page] || page}`,
      icon: 'sliders', title: label, sub: 'Settings', done: 0, s: score(q, label, kw) }))) },
  ];
  return groups.filter((g) => g.items.length).map((g) => ({ ...g, total: g.items.length, items: g.items.slice(0, PER_GROUP) }));
}

export function initSearch(DM) {
  const { Store, Modal } = DM; const { esc, icon } = DM.helpers;
  const input = document.getElementById('srInput'), out = document.getElementById('srResults');
  if (!input || !out) return;

  const row = (g, it) => {
    const inner = `<span class="sr-ic" aria-hidden="true">${icon(it.icon)}</span><span class="sr-txt"><strong>${esc(it.title)}</strong><small>${esc(it.sub || '')}</small></span>`;
    return it.href ? `<li><a class="sr-row" href="${esc(it.href)}">${inner}</a></li>`
      : `<li><button type="button" class="sr-row" data-action="${esc(it.action)}" data-id="${esc(it.id)}">${inner}</button></li>`;
  };
  function paint() {
    const q = input.value;
    if (norm(q).length < 2) { out.innerHTML = `<p class="sr-hint">Type at least 2 letters. Search looks through your tasks, reminders, bills, appointments, shopping, household and settings.</p>`; return; }
    const groups = searchAll(Store.state, q);
    out.innerHTML = groups.length ? groups.map((g) => `<section class="sr-group" aria-label="${esc(g.label)}"><h3 class="group-title">${esc(g.label)}${g.total > g.items.length ? ` <span class="sr-more">${g.items.length} of ${g.total}</span>` : ''}</h3><ul class="sr-list">${g.items.map((it) => row(g, it)).join('')}</ul></section>`).join('')
      : `<p class="sr-hint">Nothing found for “${esc(q.trim())}”.</p>`;
  }
  input.addEventListener('input', paint);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const first = out.querySelector('.sr-row'); if (first) first.click(); } });
  // Close Search first, then the document's own action handler opens the item (capture runs before it).
  out.addEventListener('click', (e) => { if (e.target.closest('.sr-row')) Modal.close('m-search'); }, true);

  DM.registerActions({
    'open-search': () => { input.value = ''; paint(); Modal.open('m-search', { focus: '#srInput' }); },
  });
}
