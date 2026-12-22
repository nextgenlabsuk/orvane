/* ==========================================================================
   Hivora — first-run setup (0.94.0)
   After the welcome sheet's "Get started" (app.js), six short steps (look, Home layout, getting around, reminders,
   privacy, partner + payday) and a summary. Every choice is saved the moment it's tapped, so skipping or
   closing part-way keeps what was chosen. Everyone can run it again from Settings › Help & About.
   Opened by app.js (event 'hivora:setup') once the welcome sheet's name is saved, if this module has loaded.
   ========================================================================== */
import { PALETTES } from './look-logic.js';
import { readP, writeP, currentLook } from './look.js';
import { STARTERS } from './widgets-logic.js';
import { NAV_STYLES, navStyle } from './navmenu.js';
import * as uiscale from './uiscale.js';
import * as push from './push.js';
import { analyticsAvailable, analyticsChoice, setAnalytics } from './consent.js';

/** Free themes offered in setup (the rest are in Settings › Appearance). */
export const SETUP_PALETTES = ['default', 'ocean', 'forestsage', 'amethyst', 'bento'];
export const LEADS = [[0, 'At the time'], [5, '5 min before'], [15, '15 min before'], [30, '30 min before'], [60, '1 hour before']];
export const STEP_IDS = ['look', 'home', 'nav', 'remind', 'privacy', 'together', 'done'];
/** Steps shown for this device: privacy only when analytics exists in this build. */
export const stepsFor = ({ analytics = true } = {}) => STEP_IDS.filter((s) => s !== 'privacy' || analytics);

export function initSetup(DM) {
  const { Store, UI } = DM; const { esc, icon } = DM.helpers;
  let el = null, steps = [], i = 0, picks = {}, lastFocus = null;

  const fire = (action, attrs = {}) => {   // run one of the app's own actions (same as quickadd.js)
    const b = document.createElement('button'); b.type = 'button'; b.hidden = true; b.dataset.action = action;
    Object.entries(attrs).forEach(([k, v]) => { b.dataset[k] = v; }); document.body.appendChild(b); b.click(); b.remove();
  };
  const notify = () => Store.state.settings.notify || {};
  const patchNotify = (p) => Store.setSettings({ notify: { ...notify(), ...p } });
  const firstName = () => (Store.state.settings.name || '').trim().split(/\s+/)[0];
  const swatch = (id) => { const p = PALETTES[id]; const d = p.flat ? p.flat.dark : p.dark; const top = (d && (d.top || d.card || d.canvas)) || '#0b1026'; return `linear-gradient(135deg, ${p.honey || p.accent} 0 38%, ${top} 38% 100%)`; };
  const opt = (name, value, on, inner, extra = '') => `<button type="button" class="su-opt${on ? ' is-on' : ''}" role="radio" aria-checked="${on}" data-su="${name}" data-v="${esc(String(value))}"${extra}>${inner}</button>`;

  const VIEWS = {
    look: () => {
      const l = currentLook(DM); const ui = uiscale.read();
      return `<h1 class="su-h" id="suTitle">How should it look?</h1><p class="su-sub">Pick light or dark, and a colour.</p>
      <div class="su-body">
        <div class="su-seg" role="radiogroup" aria-label="Light or dark">${[['light', 'Light'], ['dark', 'Dark'], ['auto', 'Match my phone']].map(([v, n]) => opt('mode', v, l.mode === v, `<span class="su-pv su-pv--${v}" aria-hidden="true"></span>${n}`)).join('')}</div>
        <p class="su-lbl">Colour</p>
        <div class="su-sw" role="radiogroup" aria-label="Colour">${SETUP_PALETTES.map((id) => opt('palette', id, l.palette === id, `<span class="su-dot" style="background:${swatch(id)}" aria-hidden="true"></span><span class="su-sw__n">${esc(PALETTES[id].name.replace('Classic ', ''))}</span>`, ` aria-label="${esc(PALETTES[id].name)}"`)).join('')}</div>
        <p class="su-note">More themes in Settings › Appearance.</p>
        <p class="su-lbl">Text size</p>
        <div class="su-seg" role="radiogroup" aria-label="Text size">${[['s', 'Smaller'], ['m', 'Standard'], ['l', 'Larger']].map(([v, n]) => opt('text', v, ui.text === v, n)).join('')}</div>
      </div>`;
    },
    home: () => {
      const cur = picks.home || '';
      const all = [...STARTERS.map((s) => [s.id, s.name, s.desc, s.order.length]), ['default', 'A bit of everything', 'Hivora’s standard Home', 7]];
      return `<h1 class="su-h" id="suTitle">What do you want on Home?</h1><p class="su-sub">A starting layout. You can move or hide any part later.</p>
      <div class="su-body" role="radiogroup" aria-label="Home layout">${all.map(([id, n, d, k]) => opt('home', id, cur === id,
        `<span class="su-mini" aria-hidden="true"><i class="g"></i>${'<i></i>'.repeat(Math.min(k, 6) - 1)}</span><span class="su-txt"><b>${esc(n)}</b><small>${esc(d)}</small></span><span class="su-radio" aria-hidden="true"></span>`, ' data-card')).join('')}</div>`;
    },
    nav: () => `<h1 class="su-h" id="suTitle">How do you like to move around?</h1><p class="su-sub">Both reach every page.</p>
      <div class="su-body" role="radiogroup" aria-label="Navigation">${NAV_STYLES.map((s) => opt('nav', s.id, navStyle(DM) === s.id,
        `<span class="su-ic" aria-hidden="true">${s.id === 'orb' ? '◉' : '☰'}</span><span class="su-txt"><b>${esc(s.name)}</b><small>${esc(s.desc)}</small></span><span class="su-radio" aria-hidden="true"></span>`, ' data-card')).join('')}</div>`,
    remind: () => {
      const n = notify(); const lead = (n.leadMinutes || [0])[0];
      const st = picks.pushState || '';
      const line = st === 'on' ? '<p class="su-ok" role="status">✓ Notifications are on</p>'
        : st === 'ios-install' ? '<p class="su-warn" role="status">On iPhone, add Hivora to your Home Screen first, then turn them on in Settings › Notifications. <button type="button" class="link-btn" data-action="install-app">Show me how</button></p>'
        : st === 'denied' ? '<p class="su-warn" role="status">Notifications are blocked for Hivora in your browser’s settings. You can allow them there later.</p>'
        : st === 'off' ? '<p class="su-note" role="status">No problem, they stay off. Turn them on any time in Settings › Notifications.</p>'
        : st === 'signedout' ? '<p class="su-note" role="status">Sign in first, then turn them on in Settings › Notifications.</p>'
        : st === 'error' ? '<p class="su-warn" role="status">That didn’t work this time. Try again later in Settings › Notifications.</p>' : '';
      return `<h1 class="su-h" id="suTitle">Never miss a thing</h1><p class="su-sub">Hivora can nudge you before tasks, bills and appointments.</p>
      <div class="su-body">
        <button type="button" class="su-opt su-opt--row${st === 'on' ? ' is-on' : ''}" data-su="push" ${st === 'on' ? 'disabled' : ''}><span class="su-ic" aria-hidden="true">${icon('bell')}</span><span class="su-txt"><b>${st === 'on' ? 'Notifications on' : 'Turn on notifications'}</b><small>Your phone will ask you to allow them</small></span></button>
        ${line}
        <label class="su-opt su-opt--row"><span class="su-ic" aria-hidden="true">${icon('sun')}</span><span class="su-txt"><b>Morning summary</b><small>Your day in one message at ${esc(n.morningTime || '08:00')}</small></span><input type="checkbox" class="su-switch" data-su="morning" ${n.morningSummary ? 'checked' : ''}></label>
        <label class="su-opt su-opt--row"><span class="su-ic" aria-hidden="true">${icon('clock')}</span><span class="su-txt"><b>Remind me</b><small>For things with a time</small></span>
          <select class="su-select" data-su="lead" aria-label="When to remind you">${LEADS.map(([v, t]) => `<option value="${v}"${v === lead ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      </div>`;
    },
    privacy: () => {
      const c = picks.analytics !== undefined ? picks.analytics : analyticsChoice();
      return `<h1 class="su-h" id="suTitle">Help make Hivora better?</h1><p class="su-sub">Share anonymous usage, like which pages get opened. Never your tasks, names, money or messages.</p>
      <div class="su-body" role="radiogroup" aria-label="Anonymous usage">
        ${opt('analytics', 'yes', c === true, `<span class="su-ic" aria-hidden="true">${icon('chart')}</span><span class="su-txt"><b>Share anonymous usage</b><small>Helps me see what to improve</small></span><span class="su-radio" aria-hidden="true"></span>`, ' data-card')}
        ${opt('analytics', 'no', c === false, `<span class="su-ic" aria-hidden="true">${icon('lock')}</span><span class="su-txt"><b>No thanks</b><small>Nothing is sent. Hivora works exactly the same</small></span><span class="su-radio" aria-hidden="true"></span>`, ' data-card')}
        <p class="su-note">Change this any time in Settings › Privacy & Data. <a href="../privacy.html" target="_blank" rel="noopener">Privacy policy</a></p></div>`;
    },
    together: () => {
      const pd = readP(DM).payDay; const day = Number(pd) || 0; const signed = !!(DM.Account && DM.Account.user);
      return `<h1 class="su-h" id="suTitle">Share with your partner?</h1><p class="su-sub">Shopping, chores, meals and the things you choose. One Premium covers you both.</p>
      <div class="su-body">
        ${signed ? `${opt('partner', 'invite', picks.partner === 'invite', `<span class="su-ic" aria-hidden="true">${icon('share')}</span><span class="su-txt"><b>Invite my partner</b><small>Get a one-time code to send them when setup ends</small></span><span class="su-radio" aria-hidden="true"></span>`, ' data-card')}
        ${opt('partner', 'join', picks.partner === 'join', `<span class="su-ic" aria-hidden="true">${icon('user')}</span><span class="su-txt"><b>I have a code</b><small>Join your partner’s Hivora when setup ends</small></span><span class="su-radio" aria-hidden="true"></span>`, ' data-card')}`
        : '<p class="su-note">Sign in to share with a partner. You can do it later in Settings.</p>'}
        <label class="su-lbl" for="suPay">When do you get paid? <span class="su-opt-l">(optional)</span></label>
        <select class="su-select su-select--wide" id="suPay" data-su="pay"><option value="">Skip for now</option>${Array.from({ length: 28 }, (_, k) => k + 1).map((d) => `<option value="${d}"${d === day ? ' selected' : ''}>Monthly, on the ${ordinal(d)}</option>`).join('')}<option value="31"${day === 31 ? ' selected' : ''}>Monthly, on the last day</option></select>
        <p class="su-note">Lets Money work out what’s left until payday. Paid weekly or on different dates? Set it in Money.</p>
      </div>`;
    },
    done: () => {
      const l = currentLook(DM); const n = notify();
      const rows = [
        `${{ light: 'Light', dark: 'Dark', auto: 'Matches your phone' }[l.mode]} · ${PALETTES[l.palette].name.replace('Classic ', '')}`,
        picks.home ? `Home: ${picks.home === 'default' ? 'A bit of everything' : (STARTERS.find((s) => s.id === picks.home) || {}).name}` : '',
        `${navStyle(DM) === 'menu' ? 'Menu' : 'Orb'} navigation`,
        `Notifications ${n.push ? 'on' : 'off'}${n.morningSummary ? ` · summary at ${n.morningTime || '08:00'}` : ''}`,
        analyticsAvailable() && analyticsChoice() !== null ? `Anonymous usage: ${analyticsChoice() ? 'on' : 'off'}` : '',
        readP(DM).payDay ? `Payday: the ${Number(readP(DM).payDay) === 31 ? 'last day' : ordinal(readP(DM).payDay)} of the month` : '',
        picks.partner === 'invite' ? 'Next: your partner invite code' : picks.partner === 'join' ? 'Next: enter your partner’s code' : '',
      ].filter(Boolean);
      return `<div class="su-hero"><span class="su-check" aria-hidden="true">✓</span></div>
      <h1 class="su-h su-h--c" id="suTitle">You’re all set${firstName() ? `, ${esc(firstName())}` : ''}</h1><p class="su-sub su-sub--c">Here’s what we set up. Change any of it in Settings.</p>
      <ul class="su-sum">${rows.map((r) => `<li><span aria-hidden="true">✓</span>${esc(r)}</li>`).join('')}</ul>`;
    },
  };
  function ordinal(n) { n = Number(n); const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

  function draw(focusTitle = true) {
    const id = steps[i]; const mid = steps.slice(0, -1); const k = mid.indexOf(id);
    const top = k >= 0 ? `<div class="su-top">${k > 0 ? '<button type="button" class="su-back" data-su="back" aria-label="Back">‹</button>' : '<span class="su-back su-back--none" aria-hidden="true"></span>'}
      <div class="su-dots" aria-hidden="true">${mid.map((_, j) => `<i class="${j < k ? 'd' : j === k ? 'on' : ''}"></i>`).join('')}</div>
      <button type="button" class="su-skip" data-su="finish">Skip</button></div><p class="su-step">Step ${k + 1} of ${mid.length}</p>` : '';
    const canNext = id !== 'privacy' || (picks.analytics !== undefined ? true : analyticsChoice() !== null);
    const foot = id === 'done' ? `<button type="button" class="btn btn--primary su-btn" data-su="close">Open Hivora</button>${picks.partner ? '' : '<button type="button" class="btn btn--ghost su-btn" data-su="first-task">Add your first task</button>'}`
      : id === 'remind' ? `<button type="button" class="btn btn--primary su-btn" data-su="next">Next</button>`
      : `<button type="button" class="btn btn--primary su-btn" data-su="next"${canNext ? '' : ' disabled aria-disabled="true"'}>Next</button>${id === 'privacy' && !canNext ? '<p class="su-note su-note--c">Choose one to carry on, or tap Skip.</p>' : ''}`;
    el.querySelector('.su-in').innerHTML = `${top}<div class="su-main">${VIEWS[id]()}</div><div class="su-foot">${foot}</div>`;
    el.dataset.step = id;
    if (focusTitle) { const t = el.querySelector('#suTitle'); if (t) { t.tabIndex = -1; t.focus({ preventScroll: true }); } }
    el.querySelector('.su-in').scrollTop = 0;
  }
  function go(d) { i = Math.max(0, Math.min(steps.length - 1, i + d)); draw(); }
  function finish() { i = steps.length - 1; draw(); }
  function close(then) {
    if (!el) return; Store.setSettings({ onboarded: true });
    const partner = picks.partner; el.remove(); el = null; document.documentElement.classList.remove('su-open');
    if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (_) { /* gone */ }
    if (partner) { window.location.hash = '#/more'; setTimeout(() => fire(partner === 'invite' ? 'share-invite' : 'share-join-open'), 700); }
    else if (then) then();
  }

  async function onPick(t) {
    const k = t.dataset.su, v = t.dataset.v;
    if (k === 'next') return go(1);
    if (k === 'back') return go(-1);
    if (k === 'finish') return finish();
    if (k === 'close') return close();
    if (k === 'first-task') return close(() => fire('qa-open'));
    if (k === 'mode' || k === 'palette') { const l = currentLook(DM); writeP(DM, { mode: k === 'mode' ? v : l.mode, palette: k === 'palette' ? v : l.palette }); window.dispatchEvent(new CustomEvent('daymate:prefs', { detail: { key: 'look' } })); }
    else if (k === 'text') uiscale.save({ ...uiscale.read(), text: v });
    else if (k === 'home') { picks.home = v; fire('hw-starter-set', { id: v }); }
    else if (k === 'nav') writeP(DM, { nav: v });
    else if (k === 'analytics') { picks.analytics = v === 'yes'; setAnalytics(v === 'yes'); }
    else if (k === 'partner') picks.partner = picks.partner === v ? '' : v;
    else if (k === 'push') {
      t.disabled = true;
      try {
        const s = await push.getStatus(DM);
        if (s && s.state === 'ios-install') picks.pushState = 'ios-install';
        else if (s && s.state === 'signed-out') picks.pushState = 'signedout';
        else if (s && (s.state === 'unsupported' || s.state === 'unconfigured')) picks.pushState = 'error';
        else { const r = await push.enable(DM); picks.pushState = r.ok ? 'on' : r.reason === 'denied' ? 'denied' : 'off'; }
      } catch (_) { picks.pushState = 'error'; }
    } else return;
    if (el) draw(false);
    const again = el && el.querySelector(`[data-su="${k}"]${v !== undefined ? `[data-v="${CSS.escape(v)}"]` : ''}`); if (again) again.focus({ preventScroll: true });
  }

  function open(opts = {}) {
    if (el) return;
    steps = stepsFor({ analytics: analyticsAvailable() }); i = 0;
    picks = {}; lastFocus = document.activeElement;
    el = document.createElement('div'); el.id = 'setup'; el.className = 'setup';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-labelledby', 'suTitle');
    el.innerHTML = '<div class="su-in"></div>';
    el.addEventListener('click', (e) => { const t = e.target.closest('[data-su]'); if (t && t.tagName !== 'SELECT' && t.tagName !== 'INPUT') { e.preventDefault(); onPick(t); } });
    el.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.su === 'morning') patchNotify({ morningSummary: t.checked });
      else if (t.dataset.su === 'lead') patchNotify({ leadMinutes: [Number(t.value)] });
      else if (t.dataset.su === 'pay') { if (t.value) writeP(DM, { payDay: Number(t.value) }); else { const p = { ...readP(DM) }; delete p.payDay; Store.setSettings({ personalisation: p }); } }
    });
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {   // keep focus inside
        const f = [...el.querySelectorAll('button:not([disabled]), input, select, a[href]')].filter((x) => x.offsetParent !== null);
        if (!f.length) return; const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
    document.body.appendChild(el); document.documentElement.classList.add('su-open');
    draw();
    // The welcome sheet hands focus back to the page as it closes; bring it back into setup
    setTimeout(() => { if (el && !el.contains(document.activeElement)) { const t = el.querySelector('#suTitle'); if (t) t.focus({ preventScroll: true }); } }, 450);
  }

  window.addEventListener('hivora:setup', (e) => open((e && e.detail) || {}));
  DM.registerActions({ 'setup-open': () => open() });
  document.documentElement.dataset.setupReady = '1';
}
