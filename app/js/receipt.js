/* ==========================================================================
   Hivora — 0.99.2 Scan a receipt (Premium)
   A "Scan a receipt" button in the Shopping list. The photo is shrunk on the phone, read by Hivora AI on the server
   (assistant function, action "receipt": Premium + AI agreement checked there, uses one AI message), and comes back
   as a tidy item list. Nothing is changed until the person taps Done in the review sheet:
     · tick off what's on the shopping list   · save it as a saved list   · log what was paid in Money
   The photo itself is never stored.
   ========================================================================== */
import { session } from './session.js';
import { matchReceipt, toListItems, listNameFor, gbp, fitSize, normaliseReceipt, receiptTotal } from './receipt-logic.js';
import { LIMITS, cleanItems, uniqueName } from './shoplists-logic.js';
import { getPref, setPref } from './prefs.js';
import { trolley, guessCategory } from './shopping-logic.js';
import { boughtChange } from './stock-logic.js';

export function initReceipt(DM) {
  const { Store, Account, UI, Modal } = DM;
  const { $, esc, icon, cleanText, todayStr } = DM.helpers;
  const body = $('#rcBody'), file = $('#rcFile'), sort = document.querySelector('.shop__sort');
  if (!body || !file || !sort) return;

  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'btn btn--sm btn--ghost shop__scan'; btn.dataset.action = 'receipt-scan';
  btn.innerHTML = `${icon('receipt')}<span>Scan a receipt</span>`;
  sort.after(btn);
  // 0.99.3: past receipts live in Money › Expenses › Receipts
  const past = document.createElement('button');
  past.type = 'button'; past.className = 'link-btn shop__pastrc'; past.dataset.action = 'receipt-list'; past.textContent = 'Past receipts';
  btn.after(past);
  const vBody = $('#rcvBody'); let viewId = '';

  // st.mode: 'reading' | 'review' | 'error'
  let st = { mode: 'reading', receipt: null, matches: [], keep: [], tick: true, save: false, listName: '', spend: false, kitchen: true, error: '', used: null, limit: null };

  /* ---- the photo: shrink to ≤ 1600 px JPEG on the phone, so it's quick to send and costs less to read ---- */
  function loadImage(f) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(f); const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); res(img); };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('unreadable')); };
      img.src = url;
    });
  }
  async function shrink(f) {
    const img = await loadImage(f);
    const { w, h } = fitSize(img.naturalWidth, img.naturalHeight, 1600); if (!w) throw new Error('unreadable');
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0, w, h);
    const url = c.toDataURL('image/jpeg', 0.82);
    return url.slice(url.indexOf(',') + 1);
  }
  async function errorBody(err) {
    try { if (err && err.context && typeof err.context.json === 'function') return await err.context.json(); } catch (_) { /* not JSON */ }
    return {};
  }
  const MESSAGES = {
    premium_required: 'Scanning receipts is part of Premium.',
    consent_required: 'Hivora AI reads the receipt, so it needs your OK first. Open Ask Hivora, agree, then try again.',
    limit_reached: 'You’ve used today’s Hivora AI messages. Try again tomorrow.',
    bad_image: 'That photo couldn’t be used. Try a JPEG or PNG photo of the receipt.',
    ai_not_configured: 'Receipt scanning isn’t switched on yet.',
    provider_busy: 'Hivora AI is busy right now. Try again in a minute.',
  };

  async function read(f) {
    st = { ...st, mode: 'reading', receipt: null, error: '' }; draw();
    Modal.open('m-receipt');
    let image;
    try { image = await shrink(f); } catch (_) { st.mode = 'error'; st.error = 'That photo couldn’t be opened. Try taking it again.'; draw(); return; }
    try {
      const { data, error } = await session.client.functions.invoke('assistant', { body: { action: 'receipt', image, mime: 'image/jpeg' } });
      if (error) {
        const j = await errorBody(error);
        st.mode = 'error'; st.error = MESSAGES[j.error] || 'Couldn’t read the receipt just now. Check your connection and try again.'; st.code = j.error || ''; draw(); return;
      }
      const r = data && data.receipt;
      if (!r || !r.isReceipt || !Array.isArray(r.items) || !r.items.length) {
        st.mode = 'error'; st.error = r && r.isReceipt === false ? 'That doesn’t look like a receipt. Try a photo of the whole receipt, flat and in good light.' : 'Hivora couldn’t make out the items. Try a flatter, closer photo in good light.'; st.code = ''; draw(); return;
      }
      st.used = data.used; st.limit = data.limit;
      review(r);
    } catch (_) { st.mode = 'error'; st.error = 'Couldn’t read the receipt just now. Check your connection and try again.'; st.code = ''; draw(); }
  }

  function review(r) {
    const matches = matchReceipt(r.items, Store.state.shopping);
    const already = getPref('receiptSeen');
    const key = `${r.store}|${r.totalPence}|${r.items.length}`;
    st = { ...st, mode: 'review', receipt: r, matches, keep: r.items.map(() => true), tick: matches.length > 0, save: false,
      listName: listNameFor(r.store), kitchen: getPref('rcKitchen') !== false, spend: r.totalPence !== null && !(already && already.key === key && already.day === todayStr()), key };
    draw();
  }

  /* ---- the sheet ---- */
  function draw() {
    if (st.mode === 'reading') {
      body.innerHTML = `<div class="rc-wait"><span class="spinner" aria-hidden="true"></span><p><strong>Reading your receipt…</strong></p><p class="fine">This takes a few seconds.</p></div>`;
      return;
    }
    if (st.mode === 'error') {
      const upsell = st.code === 'premium_required' && Account.showUpsell();
      body.innerHTML = `<div class="rc-wait rc-err"><p>${esc(st.error)}</p>
        <div class="sheet__actions">${upsell ? `<button type="button" class="btn btn--gold" data-action="receipt-premium">${icon('sparkles')} See Premium</button>` : `<button type="button" class="btn btn--primary" data-action="receipt-again">${icon('receipt')} Try another photo</button>`}</div></div>`;
      return;
    }
    const r = st.receipt; const n = r.items.length;
    const onList = new Map(st.matches.map((m) => [m.line, m.shopName]));
    const kept = st.keep.filter(Boolean).length;
    const rows = r.items.map((it, i) => `<li class="rc-item${st.keep[i] ? '' : ' is-off'}">
        <label><input type="checkbox" data-rc-keep="${i}"${st.keep[i] ? ' checked' : ''}>
          <span class="rc-item__name">${esc(it.name)}${it.quantity > 1 ? ` <span class="shop__qty">×${it.quantity}</span>` : ''}${onList.has(i) ? `<span class="rc-tag">${icon('check')} On your list${onList.get(i).toLowerCase() !== it.name.toLowerCase() ? `: ${esc(onList.get(i))}` : ''}</span>` : ''}</span>
          <span class="rc-item__p">${it.pence !== null ? esc(gbp(it.pence)) : ''}</span></label></li>`).join('');
    const tickN = st.matches.filter((m) => st.keep[m.line]).length, kitchenN = kitchenLines().length;
    body.innerHTML = `
      <p class="rc-sum"><strong>${esc(r.store || 'Your shop')}</strong>${r.totalPence !== null ? ` · ${esc(gbp(r.totalPence))}` : ''} · ${n} ${n === 1 ? 'item' : 'items'}</p>
      <p class="fine">Check the list. Untick anything that was read wrongly or that you don’t want.</p>
      <ul class="rc-items">${rows}</ul>
      <div class="rc-opts" role="group" aria-label="What to do with it">
        ${st.matches.length ? `<label class="rc-opt"><input type="checkbox" data-rc-opt="tick"${st.tick ? ' checked' : ''}><span><strong>Tick off ${tickN} on your shopping list</strong><small>They move to In the trolley.</small></span></label>`
          : `<p class="rc-opt rc-opt--none">${icon('info')}<span>Nothing on your shopping list matches this receipt.</span></p>`}
        ${kitchenN ? `<label class="rc-opt"><input type="checkbox" data-rc-opt="kitchen"${st.kitchen ? ' checked' : ''}><span><strong>Add ${st.tick && tickN ? `the other ${kitchenN}` : kitchenN} to the kitchen</strong><small>${st.tick && tickN ? 'What you tick off goes in anyway. This adds the rest, for ' : 'For '}Shopping › In the kitchen.</small></span></label>` : ''}
        <label class="rc-opt"><input type="checkbox" data-rc-opt="save"${st.save ? ' checked' : ''}><span><strong>Save as a list</strong><small>To add the same shop again next time.</small></span></label>
        ${st.save ? `<div class="field rc-name"><label class="field__label" for="rcListName">List name</label><input class="input" id="rcListName" type="text" maxlength="${LIMITS.name}" value="${esc(st.listName)}"></div>` : ''}
        ${r.totalPence !== null ? `<label class="rc-opt"><input type="checkbox" data-rc-opt="spend"${st.spend ? ' checked' : ''}><span><strong>Log ${esc(gbp(r.totalPence))} in Money</strong><small>As Food &amp; drink spending today.</small></span></label>` : ''}
      </div>
      <div class="sheet__actions"><button type="button" class="btn btn--ghost" data-action="receipt-again">Different photo</button><button type="button" class="btn btn--primary" data-action="receipt-done"${kept ? '' : ' disabled'}>Done</button></div>
      ${st.limit ? `<p class="fine rc-left">${Math.max(0, st.limit - st.used)} of ${st.limit} Hivora AI messages left today.</p>` : ''}`;
  }
  body.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-rc-keep]')) { st.keep[Number(t.dataset.rcKeep)] = t.checked; draw(); const again = body.querySelector(`[data-rc-keep="${t.dataset.rcKeep}"]`); if (again) again.focus(); }
    else if (t.matches('[data-rc-opt]')) { st[t.dataset.rcOpt] = t.checked; draw(); const again = body.querySelector(`[data-rc-opt="${t.dataset.rcOpt}"]`); if (again) again.focus(); if (t.dataset.rcOpt === 'save' && t.checked) { const n = $('#rcListName'); if (n) n.select(); } }
  });
  body.addEventListener('input', (e) => { if (e.target.id === 'rcListName') st.listName = e.target.value; });

  /** 0.100.1: receipt lines that go straight into the kitchen: kept, and not ones being ticked off on the list (ticking
   *  already adds those, see stock.js), so nothing is counted twice. → [{ name, quantity }] */
  function kitchenLines() {
    const r = st.receipt; if (!r) return [];
    const ticking = new Set(st.tick ? st.matches.filter((m) => { const s = Store.get('shopping', m.shopId); return s && !s.checked; }).map((m) => m.line) : []);
    return r.items.filter((it, i) => st.keep[i] && !ticking.has(i));
  }
  function done() {
    const r = st.receipt; if (!r) return;
    const items = r.items.filter((_, i) => st.keep[i]);
    const undo = []; const said = [];
    const toKitchen = st.kitchen ? kitchenLines() : [];   // worked out before ticking off, or the ticked ones would count twice
    if (st.tick) {
      const ids = st.matches.filter((m) => st.keep[m.line]).map((m) => m.shopId).filter((id) => { const s = Store.get('shopping', id); return s && !s.checked; });
      ids.forEach((id) => Store.update('shopping', id, { checked: true }));
      if (ids.length) { said.push(`${ids.length} ticked off`); undo.push(() => ids.forEach((id) => Store.get('shopping', id) && Store.update('shopping', id, { checked: false }))); }
    }
    if (st.save && items.length) {
      if (Store.state.shoplists.length >= LIMITS.lists) UI.toast(`You can keep up to ${LIMITS.lists} saved lists. Delete one first.`);
      else {
        const name = uniqueName(cleanText(st.listName, LIMITS.name) || listNameFor(r.store), Store.state.shoplists);
        const rec = Store.add('shoplists', { name, items: cleanItems(toListItems(items)) });
        if (rec) { said.push(`saved as “${name}”`); undo.push(() => Store.remove('shoplists', rec.id)); }
      }
    }
    if (st.kitchen) {     // 0.100.1: the rest of the receipt into the kitchen
      const made = [], topped = [];
      for (const it of toKitchen) {
        const stock = Store.state.household.filter((h) => h.kind === 'stock');
        const ch = boughtChange(stock, { name: it.name, quantity: it.quantity > 1 ? String(it.quantity) : '' }); if (!ch) continue;
        if (ch.update) { const was = Store.get('household', ch.update.id); topped.push({ id: ch.update.id, count: was ? was.count : 0 }); Store.update('household', ch.update.id, { count: ch.update.count }); }
        else { const rec = Store.add('household', ch.create); if (rec) made.push(rec.id); }
      }
      if (made.length + topped.length) {
        said.push(`${made.length + topped.length} in the kitchen`);
        undo.push(() => { made.forEach((id) => Store.remove('household', id)); topped.forEach((t) => Store.get('household', t.id) && Store.update('household', t.id, { count: t.count })); });
      }
    }
    if (st.receipt) setPref('rcKitchen', !!st.kitchen);
    let spendId = '';
    if (st.spend && r.totalPence > 0) {
      const rec = Store.add('household', { kind: 'spend', title: cleanText(r.store, 40) || 'Shopping', text: '', pence: r.totalPence, date: todayStr(), cat: 'food' });
      if (rec) {
        spendId = rec.id;
        said.push(`${gbp(r.totalPence)} logged`); setPref('receiptSeen', { key: st.key, day: todayStr() });
        const t = trolley(Store.state.shopping); if (t.count) setPref('shopPaid', { key: t.key, pence: r.totalPence, day: todayStr() });
        undo.push(() => Store.remove('household', rec.id));
      }
    }
    // 0.99.3: the receipt itself is always kept (as text, never the photo) in Money › Expenses › Receipts
    const saved = normaliseReceipt({ store: r.store, date: todayStr(), totalPence: r.totalPence, items, spendId });
    if (saved && Store.state.receipts) {
      const rec = Store.add('receipts', saved);
      said.push('kept in Receipts'); undo.push(() => Store.remove('receipts', rec.id));
    }
    Modal.close('m-receipt'); st.receipt = null;
    DM.views.renderAll();
    UI.toast(said.length ? `Receipt: ${said.join(' · ')}` : 'Nothing changed', said.length ? { action: { label: 'Undo', fn: () => { undo.forEach((f) => f()); DM.views.renderAll(); } } } : undefined);
  }

  /* ---- 0.99.3: one saved receipt ---- */
  const niceDay = (d) => { try { const [y, m, dd] = d.split('-').map(Number); return new Date(y, m - 1, dd).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }); } catch (_) { return d; } };
  function drawView() {
    const r = viewId && Store.get('receipts', viewId);
    if (!r || !vBody) { Modal.close('m-rcview'); return; }
    const t = receiptTotal(r);
    const spend = r.spendId && Store.get('household', r.spendId);
    $('#rcvTitle').textContent = r.store || 'Receipt';
    vBody.innerHTML = `<p class="rc-sum"><strong>${esc(niceDay(r.date))}</strong>${t !== null ? ` · ${esc(gbp(t))}` : ''} · ${r.items.length} ${r.items.length === 1 ? 'item' : 'items'}</p>
      ${spend ? `<p class="fine">${icon('check')} Logged in Money as ${esc(gbp(spend.pence))} spending.</p>` : ''}
      <ul class="rc-items">${r.items.map((it) => `<li class="rc-item"><div class="rc-item__row"><span class="rc-item__name">${esc(it.name)}${it.quantity > 1 ? ` <span class="shop__qty">×${it.quantity}</span>` : ''}</span><span class="rc-item__p">${it.pence !== null ? esc(gbp(it.pence)) : ''}</span></div></li>`).join('')}</ul>
      <div class="sheet__actions rc-vactions">
        <button type="button" class="btn btn--primary" data-action="receipt-reshop">${icon('basket')} Add all to shopping list</button>
        <button type="button" class="btn btn--ghost" data-action="receipt-savelist">${icon('list')} Save as a list</button>
        <button type="button" class="btn btn--ghost btn--danger" data-action="receipt-delete">${icon('trash')} Delete receipt</button>
      </div>`;
  }
  function openView(id) { viewId = id; drawView(); Modal.open('m-rcview'); }
  function reshop() {
    const r = Store.get('receipts', viewId); if (!r) return;
    const open = new Set(Store.state.shopping.filter((s) => !s.checked).map((s) => s.name.toLowerCase()));
    const ids = [];
    r.items.forEach((it) => { if (open.has(it.name.toLowerCase())) return; open.add(it.name.toLowerCase()); ids.push(Store.add('shopping', { name: it.name, quantity: it.quantity > 1 ? String(it.quantity) : '', category: guessCategory(it.name), checked: false }).id); });
    Modal.close('m-rcview'); DM.views.renderAll();
    UI.toast(ids.length ? `Added ${ids.length} to your shopping list` : 'Everything is already on your list', ids.length ? { action: { label: 'Undo', fn: () => { ids.forEach((id) => Store.remove('shopping', id)); DM.views.renderAll(); } } } : undefined);
  }
  function saveList() {
    const r = Store.get('receipts', viewId); if (!r) return;
    if (Store.state.shoplists.length >= LIMITS.lists) { UI.toast(`You can keep up to ${LIMITS.lists} saved lists. Delete one first.`); return; }
    const [y, m, d] = r.date.split('-').map(Number);
    const name = uniqueName(listNameFor(r.store, new Date(y, m - 1, d)), Store.state.shoplists);
    const rec = Store.add('shoplists', { name, items: cleanItems(toListItems(r.items)) });
    Modal.close('m-rcview'); DM.views.renderAll();
    UI.toast(`Saved as “${name}”`, { action: { label: 'Undo', fn: () => { Store.remove('shoplists', rec.id); DM.views.renderAll(); } } });
  }
  function del() {
    const r = Store.remove('receipts', viewId); Modal.close('m-rcview'); viewId = ''; DM.views.renderAll();
    if (r) UI.toast('Receipt deleted', { action: { label: 'Undo', fn: () => { Store.restore('receipts', r.item, r.index); DM.views.renderAll(); } } });
  }

  const pick = () => { file.value = ''; file.click(); };
  file.addEventListener('change', () => { const f = file.files && file.files[0]; if (f) read(f); });

  DM.registerActions({
    'receipt-scan': () => {
      if (!session.user || !session.client) { UI.toast('Sign in to scan receipts'); return; }
      if (Account.planKnown() && Account.getPlan() !== 'premium') { if (Account.showUpsell()) DM.views.openPremium('receipt-scan'); else UI.toast('Scanning receipts is part of Premium.'); return; }
      pick();
    },
    'receipt-again': () => pick(),
    'receipt-done': () => done(),
    'receipt-open': (el) => { if (el.dataset.id) openView(el.dataset.id); },
    'receipt-reshop': () => reshop(),
    'receipt-savelist': () => saveList(),
    'receipt-delete': () => del(),
    'receipt-list': () => {
      if (Modal.isOpen && Modal.isOpen('m-shopping')) Modal.close('m-shopping');
      window.dispatchEvent(new CustomEvent('hivora:money-tab', { detail: { tab: 'receipts' } }));
      location.hash = '#/money';
    },
    'receipt-premium': () => { Modal.close('m-receipt'); setTimeout(() => DM.views.openPremium('receipt-scan'), 260); },
  });
}
