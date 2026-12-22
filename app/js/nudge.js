/* ==========================================================================
   Hivora — Send to partner (0.97.0, claude/send-to-partner-spec.md)
   A short preset message about one shopping item or appointment/reminder, to the person you share Hivora with:
   "Can you grab this? Cranberry sauce". They get a push and a card at the top of Home with On it / Got it already /
   Can't today (or OK for "just so you know"), and the sender sees the answer on the item.
   Data: table public.nudges + RPCs nudge_send / nudge_answer / nudge_seen (migration 036); push: edge function
   send-nudge. Fetched on open, every minute while Hivora is on screen, and straight away when a nudge push arrives.
   Nothing shows unless signed in, connected to a partner, and the database has 036.
   ========================================================================== */
import { session } from './session.js';
import { PRESETS, NOTE_MAX, msgLabel, isInfo, defaultMsg, firstName, ago, sentFor, senderLine, inbox, pushBody, cleanNote } from './nudge-logic.js';

const st = { list: [], ok: false, me: '', partner: '', partnerId: '', circleId: '', dismissed: [], DM: null, busy: false };
const KEEP = 'hivora:nudgeDismissed';

/** For shopping.js: the send button and the sender's line for one item (empty strings when not available). */
export function nudgeShopBits(item) {
  if (!st.ok || !item || item.checked) return { btn: '', line: '' };
  const { esc, icon } = st.DM.helpers;
  const n = sentFor(st.list, 'shopping', item.id, st.me);
  const p = firstName(st.partner);
  return {
    btn: `<button type="button" class="icon-btn nudge-btn${n ? ' is-sent' : ''}" data-action="nudge-open" data-kind="shopping" data-id="${esc(item.id)}" aria-label="Send ${esc(item.name)} to ${esc(p)}">${icon('send')}</button>`,
    line: n ? `<span class="nudge-line" data-answer="${esc(n.answer || '')}">${esc(senderLine(n, st.partner))}</span>` : '',
  };
}

export function initNudges(DM) {
  st.DM = DM;
  const { Store, Account, UI, Modal } = DM; const { $, esc, icon, dayLabel } = DM.helpers;
  try { st.dismissed = JSON.parse(localStorage.getItem(KEEP) || '[]').slice(-50); } catch (_) { st.dismissed = []; }
  let sheet = { kind: '', id: '', msg: '' };
  let lastFetch = 0, timer = null;

  const client = () => session.client;
  function whoNow() {
    const c = Account.circle; const u = Account.user;
    const me = (c && (c.members || []).find((m) => m.me)) || null, other = (c && (c.members || []).find((m) => !m.me)) || null;
    st.me = (u && u.id) || (me && me.id) || ''; st.partner = (other && other.name) || 'your partner';
    st.partnerId = (other && other.id) || ''; st.circleId = (c && c.id) || '';
    return !!(u && st.me && other && client());
  }
  const rerender = () => { try { DM.views.renderAll(); } catch (_) { /* not ready */ } };

  async function fetchNow(force = false) {
    if (!whoNow()) { if (st.ok) { st.ok = false; rerender(); } return; }
    if (!force && Date.now() - lastFetch < 15000) return;
    lastFetch = Date.now();
    const since = new Date(Date.now() - 2 * 864e5).toISOString();
    const { data, error } = await client().from('nudges').select('*').gt('created_at', since).order('created_at', { ascending: false }).limit(100);
    if (error) {
      // 036 not applied yet (or offline): hide the feature, keep what we had if it's just the network
      if (/PGRST205|42P01|does not exist|Could not find/i.test(`${error.code} ${error.message}`)) { st.ok = false; st.list = []; rerender(); }
      return;
    }
    const before = JSON.stringify([st.ok, st.list.map((n) => [n.id, n.answer, n.seen_at])]);
    st.ok = true; st.list = Array.isArray(data) ? data : [];
    if (JSON.stringify([st.ok, st.list.map((n) => [n.id, n.answer, n.seen_at])]) !== before) rerender();
  }
  const push = (id) => { try { client().functions.invoke('send-nudge', { body: { id } }).catch(() => {}); } catch (_) { /* push is a bonus */ } };

  /* ---------- the send sheet ---------- */
  function itemOf(kind, id) { return kind === 'shopping' ? Store.get('shopping', id) : Store.get('reminders', id); }
  function detailOf(kind, it) {
    if (kind === 'shopping') return 'On your shared shopping list';
    const t = it.time ? ` · ${fmtTime(it.time)}` : '';
    return `${dayLabel(it.date)}${t}${it.location ? ` · ${it.location}` : ''}`.slice(0, 120);
  }
  function fmtTime(hm) { const [h, m] = String(hm).split(':').map(Number); if (!Number.isFinite(h)) return ''; return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, '0')}` : ':00'}${h < 12 ? 'am' : 'pm'}`; }
  const sharedNow = (it) => !!(it && it.circleId && it.circleId === st.circleId);

  function openSheet(kind, id) {
    if (!whoNow() || !st.ok) return;
    const it = itemOf(kind, id); if (!it) return;
    sheet = { kind, id, msg: defaultMsg(kind) };
    const p = firstName(st.partner); const title = kind === 'shopping' ? it.name : it.title;
    $('#nudgeTitle').textContent = `Send to ${p}`;
    $('#nudgeItem').innerHTML = `<span class="nudge-item__ic nudge-item__ic--${kind}" aria-hidden="true">${icon(kind === 'shopping' ? 'basket' : 'calendar')}</span><span class="nudge-item__txt"><b>${esc(title)}</b><small>${esc(detailOf(kind, it))}</small></span>`;
    drawPresets();
    const note = $('#nudgeNote'); note.value = ''; note.maxLength = NOTE_MAX; note.placeholder = kind === 'shopping' ? 'e.g. the Ocean Spray one' : 'e.g. doors open 1:30';
    // "Put it on Sonya's calendar too" only for an appointment/reminder that isn't shared yet and can be
    const canShare = kind === 'reminder' && !sharedNow(it) && !!(Account.circle && Account.circle.eventsBills) && !(it.ownerId && it.ownerId !== st.me);
    $('#nudgeShareRow').hidden = !canShare; $('#nudgeShare').checked = canShare;
    $('#nudgeShareText').textContent = `Put it on ${p}’s calendar too`;
    $('#nudgeSendLabel').textContent = `Send to ${p}`;
    $('#nudgeSmall').textContent = `${p} gets a notification on their phone and can tap On it or Got it. You’ll see the answer here.`;
    $('#nudgeError').textContent = '';
    Modal.open('m-nudge', { focus: '#nudgeSend' });
  }
  function drawPresets() {
    $('#nudgePresets').innerHTML = PRESETS[sheet.kind].map((p) => `<button type="button" class="nudge-pill${p.id === sheet.msg ? ' is-on' : ''}" role="radio" aria-checked="${p.id === sheet.msg}" data-action="nudge-msg" data-msg="${p.id}">${esc(p.label)}</button>`).join('');
  }

  async function send() {
    if (st.busy) return;
    const it = itemOf(sheet.kind, sheet.id); if (!it) { Modal.close('m-nudge'); return; }
    const btn = $('#nudgeSend'); st.busy = true; btn.disabled = true; $('#nudgeError').textContent = '';
    try {
      if (sheet.kind === 'reminder' && !$('#nudgeShareRow').hidden && $('#nudgeShare').checked && !sharedNow(it)) {
        Store.update('reminders', it.id, { circleId: st.circleId });     // same as ticking "Share with your partner"
        try { await (session.sync && session.sync.sync ? session.sync.sync() : null); } catch (_) { /* it syncs later */ }
      }
      const title = sheet.kind === 'shopping' ? it.name : it.title;
      const { data, error } = await client().rpc('nudge_send', { p_kind: sheet.kind, p_item_id: String(it.id), p_item_title: String(title).slice(0, 80),
        p_item_detail: sheet.kind === 'shopping' ? '' : detailOf('reminder', it), p_msg: sheet.msg, p_note: cleanNote($('#nudgeNote').value) });
      if (error || !data || !data.ok) {
        const why = (data && data.error) || '';
        $('#nudgeError').textContent = why === 'limit' ? 'That’s a lot of messages today. You can send more tomorrow.'
          : why === 'no_partner' ? 'You’re not connected to a partner any more.' : 'That didn’t send. Check your connection and try again.';
        return;
      }
      push(data.id);
      Modal.close('m-nudge');
      UI.toast(`Sent to ${firstName(st.partner)}`);
      await fetchNow(true);
    } finally { st.busy = false; btn.disabled = false; }
  }

  /* ---------- the receiver's side ---------- */
  function card(n, compact = false) {
    const from = firstName(st.partner);
    const info = isInfo(n.msg);
    const it = n.kind === 'shopping' ? Store.get('shopping', n.item_id) : Store.get('reminders', n.item_id);
    const answers = info ? `<button type="button" class="btn btn--primary btn--sm" data-action="nudge-answer" data-id="${esc(n.id)}" data-answer="ok">${icon('check')}OK</button>`
      : `<button type="button" class="btn btn--primary btn--sm" data-action="nudge-answer" data-id="${esc(n.id)}" data-answer="on_it">${icon('check')}On it</button>
         <button type="button" class="btn btn--ghost btn--sm" data-action="nudge-answer" data-id="${esc(n.id)}" data-answer="got_it">Got it already</button>
         <button type="button" class="btn btn--ghost btn--sm" data-action="nudge-answer" data-id="${esc(n.id)}" data-answer="cant">Can’t today</button>`;
    return `<article class="nudge-card${compact ? ' nudge-card--compact' : ''}" data-id="${esc(n.id)}" aria-label="Message from ${esc(from)}">
      <header class="nudge-card__head"><span class="nudge-card__av" aria-hidden="true">${esc(from.charAt(0).toUpperCase())}</span><b>${esc(from)}</b><small>${esc(ago(n.created_at))}</small>
        <button type="button" class="icon-btn nudge-card__x" data-action="nudge-dismiss" data-id="${esc(n.id)}" aria-label="Dismiss">${icon('x')}</button></header>
      <p class="nudge-card__msg">${esc(msgLabel(n.msg))}</p>
      <div class="nudge-item"><span class="nudge-item__ic nudge-item__ic--${n.kind}" aria-hidden="true">${icon(n.kind === 'shopping' ? 'basket' : 'calendar')}</span>
        <span class="nudge-item__txt"><b>${esc(n.item_title)}</b><small>${esc(n.note ? `“${n.note}”` : (n.item_detail || (n.kind === 'shopping' ? (it ? 'On your shared shopping list' : 'Shopping') : '')))}</small></span></div>
      <div class="nudge-card__btns">${answers}</div>
    </article>`;
  }
  function drawInbox() {
    const host = $('#nudgeInbox'); if (!host) return;
    const view = document.getElementById('view-home');                 // always first on Home, above any card or widget
    if (view && view.firstElementChild !== host) view.prepend(host);
    const items = st.ok ? inbox(st.list, st.me, Date.now(), st.dismissed) : [];
    host.hidden = !items.length || DM.route !== 'home';
    host.innerHTML = items.slice(0, 3).map((n) => card(n)).join('');
  }
  function drawBell() {
    if (DM.route !== 'notifications') return;
    const view = document.getElementById('view-notifications'); if (!view) return;
    let box = view.querySelector('.nudge-bell');
    const items = st.ok ? inbox(st.list, st.me, Date.now(), st.dismissed) : [];
    if (!items.length) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('section'); box.className = 'nudge-bell'; box.setAttribute('aria-label', `From ${firstName(st.partner)}`); view.prepend(box); }
    box.innerHTML = `<h2 class="group-title">From ${esc(firstName(st.partner))}</h2>${items.map((n) => card(n, true)).join('')}`;
  }
  async function answer(id, a) {
    const n = st.list.find((x) => x.id === id); if (!n) return;
    const { data, error } = await client().rpc('nudge_answer', { p_id: id, p_answer: a });
    if (error || !data || !data.ok) { UI.toast('That didn’t send. Try again in a moment.'); return; }
    n.answer = a; n.answered_at = new Date().toISOString(); n.seen_at = n.seen_at || n.answered_at;
    if (a === 'got_it' && n.kind === 'shopping') { const it = Store.get('shopping', n.item_id); if (it && !it.checked) Store.update('shopping', it.id, { checked: true }); }
    if (a !== 'ok') push(id);
    UI.toast(a === 'on_it' ? `Told ${firstName(st.partner)} you’re on it` : a === 'got_it' ? `Told ${firstName(st.partner)} you got it` : a === 'cant' ? `Told ${firstName(st.partner)} you can’t today` : 'Done');
    rerender();
  }
  async function dismiss(id) {
    st.dismissed = [...st.dismissed.filter((x) => x !== id), id].slice(-50);
    try { localStorage.setItem(KEEP, JSON.stringify(st.dismissed)); } catch (_) { /* storage off */ }
    rerender();
    try { await client().rpc('nudge_seen', { p_id: id }); } catch (_) { /* best effort */ }
  }

  /* ---------- the reminder sheet ---------- */
  window.addEventListener('hivora:reminder-sheet', (e) => {
    const b = $('#reminderNudge'), line = $('#reminderNudgeLine'); if (!b) return;
    const id = e.detail && e.detail.id; const r = id ? Store.get('reminders', id) : null;
    const show = !!(r && st.ok && whoNow() && r.kind !== 'bill' && !r.done);
    b.hidden = !show; b.dataset.id = id || '';
    $('#reminderNudgeLabel').textContent = `Send to ${firstName(st.partner)}`;
    const n = show ? sentFor(st.list, 'reminder', id, st.me) : null;
    line.hidden = !n; line.textContent = n ? senderLine(n, st.partner) : '';
  });

  DM.registerActions({
    'nudge-open': (el) => { const id = el.dataset.id || (el.closest('[data-id]') || {}).dataset?.id; openSheet(el.dataset.kind || 'shopping', id); },
    'nudge-open-reminder': (el) => { const id = el.dataset.id; Modal.close('m-reminder'); setTimeout(() => openSheet('reminder', id), 280); },
    'nudge-msg': (el) => { sheet.msg = el.dataset.msg; drawPresets(); const b = $(`#nudgePresets [data-msg="${sheet.msg}"]`); if (b) b.focus(); },
    'nudge-send': () => send(),
    'nudge-answer': (el) => answer(el.dataset.id, el.dataset.answer),
    'nudge-dismiss': (el) => dismiss(el.dataset.id),
  });
  DM.onRender(() => { drawInbox(); drawBell(); });

  // When to fetch: now, every minute while on screen, when Hivora comes back, and when a nudge push lands
  const tick = () => { if (document.visibilityState === 'visible') fetchNow(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') fetchNow(true); });
  if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', (e) => { if (e.data && e.data.type === 'hivora:nudge') fetchNow(true); });
  window.addEventListener('hivora:nudge-refresh', () => fetchNow(true));   // tests, and after sign-in
  timer = setInterval(tick, 60000);
  setTimeout(() => fetchNow(true), 1200);
  setInterval(() => { if (!st.ok && whoNow()) fetchNow(); }, 20000);      // picks up sign-in / joining a partner
  return { fetchNow, state: st, stop: () => clearInterval(timer) };
}
