/* ==========================================================================
   Hivora — Admin screen (Settings › Admin). Only shown to accounts listed in the database's public.admins table.
   The app never decides who is an admin: it asks is_admin(), and admin_stats() refuses anyone else
   (supabase/migrations/025_admin_stats.sql). The numbers are totals only: no names, emails or anything people typed.
   ========================================================================== */
import { session } from './session.js';

export const admin = { uid: null, is: false, checking: false, stats: null, loading: false, error: '', at: 0,
  gifts: null, giftBusy: false, giftMsg: '', giftEmail: '', giftDays: 30 };   // 0.100.6 Give Premium

/* ---------- 0.100.6 Give Premium for a set time (supabase/migrations/041_admin_gift_premium.sql decides; admins only) ---------- */
const GIFT_ERR = { not_found: 'No Hivora account uses that email.', already_premium: 'They already pay for Premium, so nothing was changed.',
  bad_days: 'Pick between 1 and 366 days.', no_gift: 'They don’t have a gift to end.', not_authorised: 'This account isn’t an admin.' };
const rpcErr = (error) => /not_authorised|42501/.test(`${error.code} ${error.message}`) ? 'not_authorised'
  : /could not find the function|PGRST202|404/i.test(`${error.code} ${error.message}`) ? 'missing' : 'failed';
export const giftError = (code) => GIFT_ERR[code] || (code === 'missing' ? 'Giving Premium isn’t switched on in the database yet.' : 'Something went wrong. Please try again.');
export async function loadGifts(onChange) {
  const client = session.client; if (!client || !admin.is) return;
  try { const { data, error } = await client.rpc('admin_gifts'); admin.gifts = !error && Array.isArray(data) ? data : admin.gifts || []; } catch (_) { /* keep what we have */ }
  onChange && onChange();
}
/** Give `days` of Premium to the account with `email`. → { ok, until } or { ok:false, error } */
export async function giveGift(email, days) {
  const client = session.client; if (!client || !admin.is) return { ok: false, error: 'not_authorised' };
  try {
    const { data, error } = await client.rpc('admin_gift_premium', { p_email: String(email || '').trim(), p_days: Number(days) });
    if (error) return { ok: false, error: rpcErr(error) };
    return data && typeof data === 'object' ? data : { ok: false, error: 'failed' };
  } catch (_) { return { ok: false, error: 'failed' }; }
}
export async function endGift(email) {
  const client = session.client; if (!client || !admin.is) return { ok: false, error: 'not_authorised' };
  try { const { data, error } = await client.rpc('admin_end_gift', { p_email: String(email || '').trim() }); return error ? { ok: false, error: rpcErr(error) } : data || { ok: false, error: 'failed' }; }
  catch (_) { return { ok: false, error: 'failed' }; }
}
const longDate = (iso) => { try { return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (_) { return ''; } };
export const GIFT_DAYS = [[7, '1 week'], [14, '2 weeks'], [30, '1 month'], [90, '3 months'], [180, '6 months'], [365, '1 year']];
export function giftHtml(esc, icon) {
  const list = admin.gifts || [];
  return `<h3 class="group-title">Give Premium</h3>
    <form class="card adm-gift" id="admGiftForm" novalidate>
      <div class="field"><label class="field__label" for="admGiftEmail">Their email (the one they sign in with)</label>
        <input class="input" id="admGiftEmail" type="email" inputmode="email" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="254" value="${esc(admin.giftEmail)}" placeholder="name@example.com"></div>
      <div class="field"><label class="field__label" for="admGiftDays">For how long</label>
        <select class="input" id="admGiftDays">${GIFT_DAYS.map(([d, l]) => `<option value="${d}"${Number(admin.giftDays) === d ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
      <button type="submit" class="btn btn--primary btn--block"${admin.giftBusy ? ' disabled' : ''}>${icon('sparkles')} ${admin.giftBusy ? 'Giving…' : 'Give Premium'}</button>
      <p class="adm-msg" id="admGiftMsg" role="status" aria-live="polite"${admin.giftMsg ? '' : ' hidden'}>${esc(admin.giftMsg)}</p>
      <p class="fine">It ends by itself on the date, and nobody is charged. Giving more to someone who already has a gift adds the time on. Someone who already pays can’t be given a gift. A partner sharing with them gets Premium too, like any Premium.</p>
    </form>
    ${list.length ? `<h3 class="group-title">Gifts running now</h3><ul class="adm-gifts">${list.map((g) => `<li><span><strong>${esc(g.email)}</strong><small>Until ${esc(longDate(g.until))}</small></span>
      <button type="button" class="btn btn--sm adm-gift__end" data-action="admin-gift-end" data-email="${esc(g.email)}" aria-label="End the gift for ${esc(g.email)} now">End now</button></li>`).join('')}</ul>` : ''}`;
}

/** Ask the database once per signed-in account. Calls onChange when the answer changes what Settings shows. */
export async function checkAdmin(uid, onChange) {
  if (!uid) { if (admin.uid || admin.is) { Object.assign(admin, { uid: null, is: false, stats: null, error: '', at: 0 }); onChange && onChange(); } return; }
  if (admin.uid === uid || admin.checking) return;
  const client = session.client; if (!client) return;
  admin.checking = true; admin.uid = uid;
  let is = false;
  try { const { data, error } = await client.rpc('is_admin'); is = !error && data === true; } catch (_) { is = false; }
  admin.checking = false;
  if (admin.uid !== uid) return;                     // signed out or switched account while asking
  const changed = is !== admin.is; admin.is = is; if (!is) admin.stats = null;
  if (changed && onChange) onChange();
}

export async function loadStats(onChange) {
  const client = session.client;
  if (!client || !admin.is || admin.loading) return;
  admin.loading = true; admin.error = ''; onChange && onChange();
  try {
    const { data, error } = await client.rpc('admin_stats');
    if (error) admin.error = /not_authorised|42501/.test(`${error.code} ${error.message}`) ? 'This account isn’t an admin.' : /could not find the function|PGRST202|404/i.test(`${error.code} ${error.message}`) ? 'The admin database update isn’t live yet.' : 'Couldn’t load the numbers. Try again.';
    else { admin.stats = data && typeof data === 'object' ? data : null; admin.at = Date.now(); }
  } catch (_) { admin.error = 'Couldn’t load the numbers. Check your connection.'; }
  admin.loading = false; onChange && onChange();
}

const n = (v) => { const x = Number(v); return Number.isFinite(x) ? x.toLocaleString('en-GB') : '–'; };
const pct = (a, b) => (Number(b) > 0 ? `${Math.round((Number(a) / Number(b)) * 100)}%` : '–');

/** The page body. esc/icon are the app helpers. */
export function adminHtml(esc, icon) {
  const s = admin.stats;
  const refresh = `<div class="rows"><button type="button" class="row" data-action="admin-refresh"${admin.loading ? ' disabled' : ''}><span class="row__icon">${icon('repeat')}</span><span class="row__text"><strong>${admin.loading ? 'Loading…' : 'Refresh'}</strong><small>${admin.at ? `Updated ${esc(new Date(admin.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }))}` : 'Get the latest numbers'}</small></span></button></div>`;
  const msg = admin.error ? `<p class="adm-msg" role="alert">${esc(admin.error)}</p>` : '';
  if (!s) return `${msg}${admin.loading || !admin.error ? '<p class="fine" role="status">Loading the numbers…</p>' : ''}${refresh}`;
  const u = s.users || {}, a = s.active || {}, p = s.premium || {}, sh = s.sharing || {}, f = s.features || {}, ai = s.ai || {};
  const tile = (label, value, sub = '') => `<div class="adm-tile"><span>${esc(label)}</span><strong>${esc(value)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</div>`;
  const facts = (rows) => `<ul class="sp-facts">${rows.map(([k, v]) => `<li><span>${esc(k)}</span><strong>${esc(v)}</strong></li>`).join('')}</ul>`;
  const days = Array.isArray(u.by_day) ? u.by_day : [];
  const max = Math.max(1, ...days.map((d) => Number(d.n) || 0));
  const chart = days.length ? `<div class="adm-chart" role="img" aria-label="Sign-ups per day for the last ${days.length} days: ${n(u.last_30)} in total">${days.map((d) => {
    const v = Number(d.n) || 0; const day = new Date(`${d.day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
    return `<span class="adm-bar" style="--h:${Math.round((v / max) * 100)}%" title="${esc(`${day}: ${v}`)}"></span>`; }).join('')}</div>
    <p class="adm-axis"><span>${esc(new Date(`${days[0].day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}</span><span>Today</span></p>` : '';
  const total = Number(u.total) || 0;
  return `${msg}
    <div class="adm-tiles">
      ${tile('Users', n(u.total), `+${n(u.last_7)} this week`)}
      ${tile('Active this week', n(a.day_7), `${pct(a.day_7, total)} of users`)}
      ${tile('Premium', n(p.total), `+${n(p.partners_covered)} partners covered`)}
      ${tile('Sharing pairs', n(sh.pairs), `${n(sh.waiting)} waiting`)}
    </div>
    <h3 class="group-title">Sign-ups, last 30 days</h3>
    ${chart}
    ${facts([['Today', n(u.today)], ['Last 7 days', n(u.last_7)], ['Last 30 days', n(u.last_30)]])}
    <h3 class="group-title">Active</h3>
    ${facts([['Today', n(a.day_1)], ['Last 7 days', n(a.day_7)], ['Last 30 days', n(a.day_30)]])}
    <p class="fine">Active means they signed in, changed something that syncs, or used Hivora AI. Just opening the app on a phone that’s already signed in isn’t counted.</p>
    <h3 class="group-title">Premium</h3>
    ${facts([['Monthly', n(p.monthly)], ['Yearly', n(p.yearly)], ['On free trial', n(p.trial)], ['Set to cancel', n(p.cancelling)], ['Lifetime', n(p.lifetime)], ['Test or manual', n(p.test)], ['Partners covered', n(p.partners_covered)]])}
    <p class="fine">Monthly or yearly is a best guess from the product name. Revenue, refunds and churn are in the RevenueCat app.</p>
    <h3 class="group-title">Who uses what</h3>
    ${facts([['Tasks', n(f.tasks)], ['Calendar events', n(f.appointments)], ['Reminders', n(f.reminders)], ['Bills', n(f.bills)], ['Shopping', n(f.shopping)], ['Household', n(f.household)], ['Pay (income)', n(f.income)], ['Budget', n(f.budget)], ['Wellbeing', n(f.wellbeing)], ['Routines', n(f.routines)], ['Memories', n(f.memories)], ['Phone alerts on', n(f.phone_alerts)]])}
    <p class="fine">People with at least one item in each part.</p>
    <h3 class="group-title">Hivora AI</h3>
    ${facts([['Messages today', n(ai.messages_today)], ['Messages, last 7 days', n(ai.messages_7)], ['People using it this week', n(ai.users_7)]])}
    ${refresh}
    <p class="fine">Totals only. This screen never shows names, emails or anything people have written, apart from the emails you’ve given Premium to.</p>`;
}
