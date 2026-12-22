/* ==========================================================================
   Hivora — Shopping list upgrade (Stage 5)
   Aisle grouping, quantities ("2 litres of milk"), auto-categorising, inline editing,
   and a sort switch. Plugs into the existing list sheet through DM.setShoppingUI; if this
   module ever fails to load, the plain list in app.js keeps working.
   ========================================================================== */
import { SHOP_CATEGORIES, groupItems, parseItem, catLabel, describe, stepQty, qtyCount, qtyLabel, MAX_COUNT, trolley } from './shopping-logic.js';
import { getPref, setPref } from './prefs.js';
import { makeSharedDot } from './shared-dot.js';
import { nudgeShopBits } from './nudge.js';

export function initShopping(DM) {
  const { Store, UI } = DM;
  const { $, esc, icon, cleanText } = DM.helpers;
  const sharedDot = makeSharedDot(DM);
  const form = $('#shoppingForm'), input = $('#shoppingInput'), list = $('#shoppingList');
  if (!form || !input || !list) return;

  let editing = '';
  let qtyOpen = '';                                   // 0.74.0: the item showing "How many?"
  const seen = new Set();
  const sortMode = () => (getPref('shopSort') === 'added' ? 'added' : 'aisle');

  /* hint line + sort switch, added to the existing sheet */
  const hint = document.createElement('p');
  hint.className = 'shop__hint'; hint.id = 'shoppingHint'; hint.setAttribute('aria-live', 'polite');
  hint.textContent = 'Tap an item to say how many. Or type “2 milk” or “500g mince”.';
  form.after(hint);
  const seg = document.createElement('div');
  seg.className = 'seg shop__sort'; seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Sort the list');
  seg.innerHTML = `<button type="button" data-action="shop-sort" data-mode="aisle">By aisle</button><button type="button" data-action="shop-sort" data-mode="added">As added</button>`;
  hint.after(seg);
  const syncSeg = () => seg.querySelectorAll('button').forEach((b) => { const on = b.dataset.mode === sortMode(); b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', String(on)); });
  syncSeg();

  /* live preview while typing */
  input.addEventListener('input', () => {
    const t = cleanText(input.value, 80);
    if (!t) { hint.textContent = 'Tap an item to say how many. Or type “2 milk” or “500g mince”.'; return; }
    const p = parseItem(t);
    hint.textContent = `Adding ${describe(p)} · ${catLabel(p.category)}`;
  });

  const catSelect = (sel) => `<select class="input shop__sel" data-f="category" aria-label="Aisle">${SHOP_CATEGORIES.map((c) => `<option value="${c.key}"${c.key === sel ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select>`;

  function row(i) {
    const isNew = !seen.has(i.id); seen.add(i.id);
    if (i.id === editing) {
      return `<li class="shop__item is-editing" data-id="${esc(i.id)}">
        <div class="shop__edit">
          <input class="input" data-f="name" type="text" maxlength="80" value="${esc(i.name)}" aria-label="Item name">
          <div class="shop__edit2"><input class="input" data-f="quantity" type="text" maxlength="30" value="${esc(i.quantity || '')}" placeholder="Qty (e.g. 2)" aria-label="Quantity">${catSelect(i.category)}</div>
          <div class="shop__edit3"><button type="button" class="btn btn--ghost" data-action="cancel-shop-edit">Cancel</button><button type="button" class="btn btn--primary" data-action="save-shop-edit">Save</button></div>
        </div></li>`;
    }
    const q = i.quantity ? `<span class="shop__qty">${esc(qtyLabel(i.quantity))}</span>` : '';
    const open = i.id === qtyOpen, n = qtyCount(i.quantity);
    // 0.74.0: tapping an item asks "How many?" (− / +, saved straight away); the full edit is one tap further
    const box = open ? `<div class="shop__qtybox" role="group" aria-label="How many ${esc(i.name)}">
        <span class="shop__qtyq">How many?</span>
        <button type="button" class="shop__step" data-action="shop-qty" data-d="-1" aria-label="One fewer"${n <= 1 ? ' disabled' : ''}>−</button>
        <output class="shop__count" aria-live="polite">${esc(i.quantity && !/^\d{1,3}$/.test(i.quantity.trim()) ? i.quantity : String(n))}</output>
        <button type="button" class="shop__step" data-action="shop-qty" data-d="1" aria-label="One more"${n >= MAX_COUNT ? ' disabled' : ''}>+</button>
        <button type="button" class="btn btn--sm btn--primary shop__qtydone" data-action="shop-qty-done">Done</button>
        <button type="button" class="link-btn shop__qtyedit" data-action="edit-shop">Change name, amount or aisle</button>
      </div>` : '';
    const nb = nudgeShopBits(i);                        // 0.97.0 Send to partner: button + "Asked Sonya" line
    return `<li class="shop__item${i.checked ? ' is-checked' : ''}${isNew ? ' is-new' : ''}${open ? ' is-qty' : ''}" data-id="${esc(i.id)}">
      <button type="button" class="check" role="checkbox" aria-checked="${i.checked}" data-action="toggle-shop" aria-label="${i.checked ? 'Untick' : 'Tick off'}: ${esc(i.name)}">${icon('check')}</button>
      <button type="button" class="shop__main" data-action="shop-qty-open" aria-expanded="${open}" aria-label="${esc(i.name)}${i.quantity ? `, ${esc(i.quantity)}` : ''}. Tap to say how many"><span class="shop__name">${esc(i.name)}</span>${q}${sharedDot(i)}${nb.line}</button>
      ${nb.btn}<button type="button" class="icon-btn icon-btn--danger" data-action="delete-shop" aria-label="Remove ${esc(i.name)}">${icon('trash')}</button>
      ${box}
    </li>`;
  }

  /* 0.75.0: after the shop, "What did you pay?" logs one total for the ticked items as spending (free from 0.96.0). The
     same trolley shows what was logged, so it isn't added twice by mistake (tap again to add another). */
  function paidBtn(items) {
    const t = trolley(items); if (!t.count) return '';
    const done = getPref('shopPaid'), same = done && done.key === t.key;
    const pro = true;   // 0.96.0: logging spending is free
    return `<li class="shop__paid"><button type="button" class="btn btn--sm${same ? '' : ' btn--primary'}" data-action="mn-spend-shop">${icon(same ? 'check' : 'card')}${same ? `Paid ${esc(formatGBP(done.pence))} · add another` : 'Paid? Add what it cost'}${pro ? '' : ' <span class="mn-pro" aria-label="Premium">★</span>'}</button>
      <small>${same ? 'Saved in Money as Food & drink.' : 'Type the total from your receipt. It goes in Money as spending.'}</small></li>`;
  }
  const formatGBP = (p) => `£${(p / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  function listHtml(items) {
    return groupItems(items, sortMode()).map((g) => {
      const head = g.label ? `<li class="shop__head" ${g.color ? `style="--dot:${g.color}"` : ''}><h3>${esc(g.label)}<span>${g.items.length}</span></h3></li>${g.key === 'done' ? paidBtn(items) : ''}` : '';
      return head + g.items.map(row).join('');
    }).join('');
  }

  function add(e) {
    const text = cleanText(input.value, 80);
    if (!text) return false;                           // empty: let app.js do its shake
    const p = parseItem(text);
    if (!p.name) return false;
    if (Store.state.shopping.some((i) => !i.checked && i.name.toLowerCase() === p.name.toLowerCase())) {
      UI.toast(`“${p.name}” is already on your list`);
      input.select();
      return true;
    }
    Store.add('shopping', { name: p.name, quantity: p.quantity, category: p.category, checked: false });
    input.value = '';
    hint.textContent = `Added ${describe(p)} · ${catLabel(p.category)}`;
    input.focus();
    return true;
  }
  DM.setShoppingUI({ list: listHtml, add });

  function saveEdit(li) {
    const id = li && li.dataset.id; const item = id && Store.get('shopping', id);
    if (!item) { editing = ''; return DM.views.renderAll(); }
    const name = cleanText(li.querySelector('[data-f=name]').value, 80);
    if (!name) { const n = li.querySelector('[data-f=name]'); n.classList.add('is-invalid'); n.focus(); return; }
    const quantity = cleanText(li.querySelector('[data-f=quantity]').value, 30);
    const category = li.querySelector('[data-f=category]').value;
    editing = '';
    Store.update('shopping', id, { name, quantity, category });
    DM.views.renderAll();
  }

  DM.registerActions({
    'shop-qty-open': (el) => { const li = el.closest('[data-id]'); const id = li ? li.dataset.id : ''; qtyOpen = qtyOpen === id ? '' : id; editing = ''; DM.views.renderAll(); },
    'shop-qty': (el) => {
      const li = el.closest('[data-id]'), item = li && Store.get('shopping', li.dataset.id); if (!item) return;
      Store.update('shopping', item.id, { quantity: stepQty(item.quantity, Number(el.dataset.d) < 0 ? -1 : 1) });
      DM.views.renderAll();
      const again = list.querySelector(`[data-id="${CSS.escape(item.id)}"] [data-action="shop-qty"][data-d="${el.dataset.d}"]`); if (again && !again.disabled) again.focus();
    },
    'shop-qty-done': () => { const id = qtyOpen; qtyOpen = ''; DM.views.renderAll(); const b = id && list.querySelector(`[data-id="${CSS.escape(id)}"] .shop__main`); if (b) b.focus(); },
    'edit-shop': (el) => { const li = el.closest('[data-id]'); editing = li ? li.dataset.id : ''; qtyOpen = ''; DM.views.renderAll(); const n = list.querySelector('.is-editing [data-f=name]'); if (n) n.focus(); },
    'cancel-shop-edit': () => { editing = ''; DM.views.renderAll(); },
    'save-shop-edit': (el) => saveEdit(el.closest('[data-id]')),
    'shop-sort': (el) => { setPref('shopSort', el.dataset.mode === 'added' ? 'added' : 'aisle'); syncSeg(); DM.views.renderAll(); },
  });
  // Escape closes "How many?" wherever focus is (− can go disabled at 1 and drop focus), but not a sheet behind it
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !qtyOpen || editing || (document.activeElement && document.activeElement.closest('.modal:not(#m-shopping)'))) return;
    if (list.contains(document.activeElement) || document.activeElement === document.body || !document.activeElement) { e.stopPropagation(); qtyOpen = ''; DM.views.renderAll(); }
  }, true);
  list.addEventListener('keydown', (e) => {
    if (!editing) return;
    if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); saveEdit(e.target.closest('[data-id]')); }
    if (e.key === 'Escape') { e.stopPropagation(); editing = ''; DM.views.renderAll(); }
  });
  const m = $('#m-shopping');
  if (m) new MutationObserver(() => { if (m.hidden) { editing = ''; qtyOpen = ''; } }).observe(m, { attributes: true, attributeFilter: ['hidden'] });
}
