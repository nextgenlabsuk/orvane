/* ==========================================================================
   Hivora — 0.100.3 Find duplicates (Settings › Privacy & Data › Find duplicates, and a nudge in Money)
   Lists what's there twice; "Delete this one" removes that copy, with Undo. Deleting one person's copy of a repeating
   bill deletes the bits not paid yet and stops its repeat, keeping what's already been paid.
   ========================================================================== */
import { findDuplicates, stopSeries, dupLabel, duplicateCount } from './duplicates-logic.js';
import { amountMap, inheritAmounts, formatPence } from './money-logic.js';

const FREQ = { once: 'Once', weekly: 'Every week', fortnightly: 'Every 2 weeks', fourweekly: 'Every 4 weeks', monthly: 'Every month', yearly: 'Every year' };

/** Filled in by initDuplicates; Settings and Money draw from it (DM itself is frozen). */
export const Duplicates = { pageHtml: () => '', moneyNudge: () => '' };

export function initDuplicates(DM) {
  const { Store, UI, Account } = DM;
  const { esc, icon } = DM.helpers;
  const me = () => (Account.user && Account.user.id) || '';
  const nice = (d) => { try { const [y, m, dd] = String(d).split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: y !== new Date().getFullYear() ? 'numeric' : undefined }); } catch (_) { return d; } };
  const who = (x) => {
    if (!x.ownerId || x.ownerId === me()) return 'You';
    const m = ((Account.circle && Account.circle.members) || []).find((p) => p.id === x.ownerId);
    return (m && m.name) || 'Your partner';
  };
  function detail(g, it, amounts) {
    const x = it.item, bits = [];
    if (g.kind === 'bill') {
      const a = amounts.get(x.id); if (a) bits.push(formatPence(a.pence) + (a.dd ? ' · Direct debit' : ''));
      bits.push(it.series ? `${FREQ[x.repeat] || 'Repeats'} · latest ${nice(x.date)}${x.done ? ' (paid)' : ''}` : nice(x.date));
    } else if (g.kind === 'pay') { bits.push(formatPence(x.pence || 0), FREQ[x.freq] || '', x.date ? `from ${nice(x.date)}` : ''); }
    else if (g.kind === 'shopping') { if (x.quantity) bits.push(x.quantity); }
    else if (g.kind === 'stock') bits.push(`${x.count || 0} in the kitchen`);
    else if (x.date) bits.push(nice(x.date) + (x.time ? ` ${x.time}` : ''));
    bits.push(`Added by ${who(x)}`);
    return bits.filter(Boolean).join(' · ');
  }
  const groups = () => findDuplicates(Store.state, me());

  /** The Settings page body. */
  function pageHtml() {
    const gs = groups();
    if (!gs.length) return `<div class="card dup-none">${icon('check')}<p><strong>No duplicates found.</strong><br>Hivora checked your bills, pay, shopping list, tasks, calendar, reminders, chores, key dates, notes and kitchen.</p></div>`;
    const amounts = inheritAmounts(Store.state.reminders, amountMap(Store.state.household));
    return `<p class="fine">${gs.length === 1 ? 'This looks like it’s there twice.' : `These ${gs.length} look like they’re there twice.`} Delete the copy you don’t want; the oldest is marked. You can undo.</p>
      ${gs.map((g) => `<section class="card dup" aria-label="${esc(g.title)}, ${esc(dupLabel(g.kind))}">
        <p class="dup__kind">${esc(dupLabel(g.kind))}</p><h3 class="dup__title">${esc(g.title)}</h3>
        ${g.kind === 'bill' && g.items.some((i) => i.series) ? '<p class="fine">Set up to repeat more than once, so it would be counted twice. Deleting a copy stops that repeat and keeps anything already paid.</p>' : ''}
        <ul class="dup__list">${g.items.map((it, i) => `<li class="dup__item"><span class="dup__text"><strong>${esc(it.item.title || it.item.name || '')}${i === 0 ? ' <span class="dup__old">Oldest</span>' : ''}</strong><small>${esc(detail(g, it, amounts))}</small></span>
          <button type="button" class="btn btn--sm dup__del" data-action="dup-delete" data-col="${esc(it.col)}" data-id="${esc(it.id)}" data-series="${it.series ? '1' : ''}" aria-label="Delete this ${esc(it.item.title || it.item.name || '')}, ${esc(detail(g, it, amounts))}">${icon('trash')} Delete this one</button></li>`).join('')}</ul></section>`).join('')}`;
  }

  /** For Money: a one-line nudge when bills or pay are there twice. */
  function moneyNudge() {
    const n = duplicateCount(Store.state, ['bill', 'pay'], me());
    return n ? `<a class="card dup-nudge" href="#/more/duplicates">${icon('copy')}<span><strong>${n === 1 ? '1 bill or pay looks doubled' : `${n} bills or pay look doubled`}</strong><small>They’d be counted twice. Tap to check.</small></span>${icon('chevron')}</a>` : '';
  }

  DM.registerActions({
    'dup-delete': (el) => {
      const col = el.dataset.col, id = el.dataset.id, it = Store.get(col, id); if (!it) return;
      const name = it.title || it.name || 'It';
      const undo = [];
      if (el.dataset.series && col === 'reminders') {
        const { remove, stop } = stopSeries(Store.state.reminders, it, me());
        for (const rid of stop) { const r = Store.get('reminders', rid); if (r) { undo.push(() => Store.get('reminders', rid) && Store.update('reminders', rid, { repeat: r.repeat })); Store.update('reminders', rid, { repeat: '' }); } }
        for (const rid of remove) { const r = Store.remove('reminders', rid); if (r) undo.push(() => Store.restore('reminders', r.item, r.index)); }
      } else {
        const r = Store.remove(col, id); if (r) undo.push(() => Store.restore(col, r.item, r.index));
      }
      DM.views.renderAll();
      const again = document.querySelector('[data-action="dup-delete"]'); if (again) again.focus();
      UI.toast(`${name}: copy deleted`, { action: { label: 'Undo', fn: () => { undo.reverse().forEach((f) => f()); DM.views.renderAll(); } } });
    },
  });
  Duplicates.pageHtml = pageHtml; Duplicates.moneyNudge = moneyNudge;
  return Duplicates;
}
