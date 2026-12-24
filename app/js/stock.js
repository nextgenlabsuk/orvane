/* ==========================================================================
   Hivora — 0.99.4 Kitchen stock
   Shopping gets a "List · In the kitchen" switch. Ticking a shopping item off (on this phone) adds it to kitchen stock
   ("Oreos 2 packs" → Oreos +2); unticking it again within 15 minutes takes that back (a mis-tap or Undo). Stock items
   are household records kind 'stock', shared with a partner like chores (migration 039). − / + change the count; at 0 an
   item moves to "Run out", where one tap puts it back on the shopping list. A partner's ticks are counted on their phone,
   never twice.
   ========================================================================== */
import { boughtChange, stepStock, stockGroups, findStock, pastShopping, MAX_STOCK_ITEMS } from './stock-logic.js';
import { parseItem, qtyCount, guessCategory } from './shopping-logic.js';
import { nameKey } from './shoplists-logic.js';
import { getPref, setPref } from './prefs.js';
import { makeSharedDot } from './shared-dot.js';

const UNDO_MS = 15 * 60 * 1000;

export function initStock(DM) {
  const { Store, UI, Modal } = DM;
  const { $, esc, icon, cleanText } = DM.helpers;
  const sharedDot = makeSharedDot(DM);
  const panel = $('#shopPanel'); if (!panel) return;
  const stock = () => Store.state.household.filter((h) => h.kind === 'stock');

  /* ---- 0.100.1: add earlier shopping (ticked-off items + receipts from the last 30 days) ----
     0.100.5: defined before the first draw(), which runs during start-up: opening the app on In the kitchen used
     past() before it existed, so Kitchen stock failed to start and none of its buttons worked. */
  const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const past = () => pastShopping({ shopping: Store.state.shopping, receipts: Store.state.receipts || [], stock: stock(), today: todayStr() });
  /* ---- ticking off adds to stock ---- */
  let seen = new Map();                 // shopping id → checked, as last seen
  const ticks = new Map();              // shopping id → { at, stockId, added } for ticks made on this phone
  let busy = false;
  const snapshot = () => { seen = new Map(Store.state.shopping.map((i) => [i.id, !!i.checked])); };
  snapshot();
  Store.subscribe((source) => {
    if (busy) return;
    if (source !== 'local') { snapshot(); return; }   // a partner's tick (or loading) is counted where it happened
    const now = Date.now(); const changes = [];
    Store.state.shopping.forEach((i) => {
      const was = seen.get(i.id);
      if (was === false && i.checked) changes.push({ i, on: true });
      if (was === true && !i.checked) changes.push({ i, on: false });
    });
    snapshot();
    if (!changes.length) return;
    busy = true;
    try {
      changes.forEach(({ i, on }) => {
        if (on) {
          const ch = boughtChange(stock(), i); if (!ch) return;
          let stockId, created = false;
          if (ch.update) { Store.update('household', ch.update.id, { count: ch.update.count }); stockId = ch.update.id; }
          else { stockId = Store.add('household', ch.create).id; created = true; }
          ticks.set(i.id, { at: now, stockId, added: ch.added, created });
        } else {
          const t = ticks.get(i.id); ticks.delete(i.id);
          if (!t || now - t.at > UNDO_MS) return;          // an old purchase being bought again isn't "un-buying" it
          const s = Store.get('household', t.stockId); if (!s) return;
          const left = stepStock(s.count, -t.added);
          if (left === 0 && t.created) Store.remove('household', s.id);   // a mis-tap on something new leaves nothing behind
          else Store.update('household', s.id, { count: left });
        }
      });
    } finally { busy = false; snapshot(); }
  });

  /* ---- the switch and the view ---- */
  const mode = () => (getPref('shopMode') === 'stock' ? 'stock' : 'list');
  const sw = document.createElement('div');
  sw.className = 'seg shop-mode'; sw.setAttribute('role', 'group'); sw.setAttribute('aria-label', 'Shopping list or kitchen stock');
  sw.innerHTML = `<button type="button" data-action="shop-mode" data-mode="list">${icon('basket')}<span>List</span></button><button type="button" data-action="shop-mode" data-mode="stock">${icon('sofa')}<span>In the kitchen</span></button>`;
  panel.prepend(sw);
  const host = document.createElement('div'); host.id = 'stockPanel'; host.className = 'stock';
  panel.append(host);

  function row(s) {
    return `<li class="stock__item" data-id="${esc(s.id)}">
      <span class="stock__name">${esc(s.title)}${sharedDot(s)}</span>
      <div class="stock__ctl" role="group" aria-label="How many ${esc(s.title)}">
        <button type="button" class="shop__step" data-action="stock-step" data-d="-1" aria-label="One fewer ${esc(s.title)}">−</button>
        <output class="shop__count" aria-live="polite">${s.count}</output>
        <button type="button" class="shop__step" data-action="stock-step" data-d="1" aria-label="One more ${esc(s.title)}">+</button>
      </div></li>`;
  }
  function outRow(s) {
    const onList = Store.state.shopping.some((i) => !i.checked && nameKey(i.name) === nameKey(s.title));
    return `<li class="stock__item is-out" data-id="${esc(s.id)}">
      <span class="stock__name">${esc(s.title)}${sharedDot(s)}</span>
      ${onList ? `<span class="stock__onlist">${icon('check')} On your list</span>` : `<button type="button" class="btn btn--sm btn--primary" data-action="stock-relist">${icon('plus')} Add to list</button>`}
      <button type="button" class="shop__step" data-action="stock-step" data-d="1" aria-label="Got one: ${esc(s.title)}">+</button>
      <button type="button" class="icon-btn icon-btn--danger" data-action="stock-remove" aria-label="Remove ${esc(s.title)} from the kitchen">${icon('trash')}</button></li>`;
  }
  function draw() {
    const m = mode();
    panel.classList.toggle('is-stock', m === 'stock');
    sw.querySelectorAll('button').forEach((b) => { const on = b.dataset.mode === m; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
    if (m !== 'stock') { host.innerHTML = ''; return; }
    const g = stockGroups(stock());
    const keep = document.activeElement && host.contains(document.activeElement) ? document.activeElement : null;
    const keepSel = keep && keep.closest('[data-id]') ? { id: keep.closest('[data-id]').dataset.id, a: keep.dataset.action, d: keep.dataset.d } : null;
    const typed = $('#stockInput') ? $('#stockInput').value : '';
    host.innerHTML = `
      <form class="quickadd" id="stockForm" autocomplete="off" novalidate>
        <input id="stockInput" class="quickadd__input" type="text" maxlength="80" placeholder="Add what’s in the kitchen…" enterkeyhint="done" aria-label="Add to kitchen stock">
        <button type="submit" class="quickadd__btn" aria-label="Add to kitchen"><svg class="icon"><use href="#i-plus"/></svg></button>
      </form>
      <p class="shop__hint">Things you tick off on your list land here. Tap − as you use them up.</p>
      ${past().length ? `<button type="button" class="btn btn--sm btn--ghost stock__import" data-action="stock-import">${icon('repeat')} Add past shopping <span class="stock__importn">${past().length}</span></button>` : ''}
      ${!g.inCount && !g.outCount ? `<div class="card hh-empty"><p>Nothing in the kitchen yet. Tick things off on your shopping list, or add what you already have above.</p></div>` : ''}
      ${g.aisles.length ? `<ul class="shop stock__list">${g.aisles.map((a) => `<li class="shop__head" style="--dot:${a.color}"><h3>${esc(a.label)}<span>${a.items.length}</span></h3></li>${a.items.map(row).join('')}`).join('')}</ul>` : ''}
      ${g.outCount ? `<section class="stock__out" aria-label="Run out"><h3 class="stock__outh">Run out<span>${g.outCount}</span></h3><p class="fine">Add them back to your list when you need them.</p>
        <ul class="shop stock__list">${g.out.map(outRow).join('')}</ul></section>` : ''}`;
    const inp = $('#stockInput'); if (inp && typed) inp.value = typed;
    if (keepSel) { const el = host.querySelector(`[data-id="${CSS.escape(keepSel.id)}"] [data-action="${keepSel.a}"]${keepSel.d ? `[data-d="${keepSel.d}"]` : ''}`) || host.querySelector(`[data-id="${CSS.escape(keepSel.id)}"] button`); if (el) el.focus(); }
  }
  DM.onRender(draw);
  draw();

  host.addEventListener('submit', (e) => {
    if (e.target.id !== 'stockForm') return;
    e.preventDefault();
    const inp = $('#stockInput'); const text = cleanText(inp.value, 80); if (!text) { inp.focus(); return; }
    const p = parseItem(text); if (!p.name) return;
    const have = findStock(stock(), p.name), n = Math.max(1, qtyCount(p.quantity));
    if (have) Store.update('household', have.id, { count: stepStock(have.count, n) });
    else if (stock().length >= MAX_STOCK_ITEMS) { UI.toast(`The kitchen can hold up to ${MAX_STOCK_ITEMS} things. Remove some you no longer buy.`); return; }
    else Store.add('household', { kind: 'stock', title: p.name, text: '', count: n, cat: p.category || guessCategory(p.name) });
    inp.value = ''; DM.views.renderAll(); const again = $('#stockInput'); if (again) again.focus();
    UI.toast(`${have ? 'Topped up' : 'Added'} ${p.name}`);
  });

  let picks = [];
  const FROM = { list: 'Ticked off', receipt: 'Receipt', both: 'Ticked off · receipt' };
  function drawImport() {
    const body = $('#stiBody'); if (!body) return;
    const on = picks.filter((p) => p.on).length;
    body.innerHTML = `<p class="fine">From your ticked-off shopping and receipts from the last 30 days. Untick anything you’ve already used up.</p>
      <div class="sti__all"><button type="button" class="btn btn--sm btn--ghost" data-action="sti-all">${on === picks.length ? 'Untick all' : 'Tick all'}</button></div>
      <ul class="sti__list">${picks.map((p, i) => `<li><label class="sti__row"><input type="checkbox" data-sti="${i}"${p.on ? ' checked' : ''}><span class="sti__name">${esc(p.name)}<small>${esc(FROM[p.from] || '')}</small></span>
        <span class="stock__ctl" role="group" aria-label="How many ${esc(p.name)}"><button type="button" class="shop__step" data-action="sti-step" data-i="${i}" data-d="-1" aria-label="One fewer ${esc(p.name)}">−</button><output class="shop__count">${p.count}</output><button type="button" class="shop__step" data-action="sti-step" data-i="${i}" data-d="1" aria-label="One more ${esc(p.name)}">+</button></span></label></li>`).join('')}</ul>
      <div class="sheet__actions"><button type="button" class="btn btn--primary btn--block" data-action="sti-add"${on ? '' : ' disabled'}>Add ${on} to the kitchen</button></div>`;
  }
  document.addEventListener('change', (e) => { const t = e.target; if (!t || !t.matches || !t.matches('[data-sti]')) return; const p = picks[Number(t.dataset.sti)]; if (p) { p.on = t.checked; drawImport(); const again = $(`[data-sti="${t.dataset.sti}"]`); if (again) again.focus(); } });

  const itemOf = (el) => { const li = el.closest('[data-id]'); return li && Store.get('household', li.dataset.id); };
  DM.registerActions({
    'shop-mode': (el) => { setPref('shopMode', el.dataset.mode === 'stock' ? 'stock' : 'list'); DM.views.renderAll(); const b = sw.querySelector(`[data-mode="${mode()}"]`); if (b) b.focus(); },
    'stock-step': (el) => {
      const s = itemOf(el); if (!s) return;
      const next = stepStock(s.count, Number(el.dataset.d) < 0 ? -1 : 1);
      Store.update('household', s.id, { count: next });
      DM.views.renderAll();
      if (next === 0) UI.toast(`${s.title} has run out`, { action: { label: 'Add to list', fn: () => relist(s.id) } });
    },
    'stock-import': () => { picks = past().map((p) => ({ ...p, on: true })); if (!picks.length) { UI.toast('Nothing new to add from past shopping'); return; } drawImport(); Modal.open('m-stockimport'); },
    'sti-all': () => { const all = picks.every((p) => p.on); picks.forEach((p) => { p.on = !all; }); drawImport(); },
    'sti-step': (el, e) => { if (e) e.preventDefault(); const p = picks[Number(el.dataset.i)]; if (!p) return; p.count = Math.max(1, stepStock(p.count, Number(el.dataset.d) < 0 ? -1 : 1)); drawImport(); const b = $(`[data-action="sti-step"][data-i="${el.dataset.i}"][data-d="${el.dataset.d}"]`); if (b) b.focus(); },
    'sti-add': () => {
      const chosen = picks.filter((p) => p.on); if (!chosen.length) return;
      const room = Math.max(0, MAX_STOCK_ITEMS - stock().length), added = [];
      for (const p of chosen.slice(0, room)) { if (findStock(stock(), p.name)) continue; added.push(Store.add('household', { kind: 'stock', title: p.name, text: '', count: p.count, cat: p.cat }).id); }
      Modal.close('m-stockimport'); DM.views.renderAll();
      UI.toast(`Added ${added.length} to the kitchen${chosen.length > room ? ` (the kitchen holds up to ${MAX_STOCK_ITEMS})` : ''}`, { action: { label: 'Undo', fn: () => { added.forEach((id) => Store.remove('household', id)); DM.views.renderAll(); } } });
    },
    'stock-relist': (el) => { const s = itemOf(el); if (s) relist(s.id); },
    'stock-remove': (el) => {
      const s = itemOf(el); if (!s) return;
      const r = Store.remove('household', s.id); DM.views.renderAll();
      if (r) UI.toast(`${s.title} removed from the kitchen`, { action: { label: 'Undo', fn: () => { Store.restore('household', r.item, r.index); DM.views.renderAll(); } } });
    },
  });
  function relist(id) {
    const s = Store.get('household', id); if (!s) return;
    if (Store.state.shopping.some((i) => !i.checked && nameKey(i.name) === nameKey(s.title))) { UI.toast(`${s.title} is already on your list`); return; }
    const it = Store.add('shopping', { name: s.title, quantity: '', category: s.cat || 'other', checked: false });
    DM.views.renderAll();
    UI.toast(`${s.title} added to your list`, { action: { label: 'Undo', fn: () => { Store.remove('shopping', it.id); DM.views.renderAll(); } } });
  }
}
