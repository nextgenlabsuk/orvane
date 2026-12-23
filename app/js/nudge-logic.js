/* ==========================================================================
   Hivora — Send to partner: the rules, with no DOM (0.97.0, claude/send-to-partner-spec.md)
   Preset messages, the sender's line on an item, the receiver's inbox, "just now" times.
   Keep the message texts in step with supabase/functions/send-nudge/index.ts.
   ========================================================================== */

export const PRESETS = {
  shopping: [
    { id: 'grab', label: 'Can you grab this?' },
    { id: 'out', label: 'We’ve run out' },
    { id: 'passing', label: 'Get it if you’re passing' },
    { id: 'have', label: 'I’ve got it, don’t worry', info: true },
  ],
  reminder: [
    { id: 'forget', label: 'Don’t forget' },
    { id: 'do', label: 'Can you do this one?' },
    { id: 'late', label: 'I’ll be late' },
    { id: 'fyi', label: 'Just so you know', info: true },
  ],
  // 0.98.0 (migration 037)
  task: [
    { id: 'do', label: 'Can you do this one?' },
    { id: 'forget', label: 'Don’t forget' },
    { id: 'help', label: 'Can you help me with this?' },
    { id: 'fyi', label: 'Just so you know', info: true },
  ],
  chore: [
    { id: 'do', label: 'Can you do this one?' },
    { id: 'turn', label: 'It’s your turn' },
    { id: 'did', label: 'I’ve done it', info: true },
  ],
};
export const KINDS = Object.keys(PRESETS);
export const KIND_ICON = { shopping: 'basket', reminder: 'calendar', task: 'list', chore: 'home' };
export const NOTE_MAX = 140;
export const DAILY_LIMIT = 30;
const ALL = [...PRESETS.shopping, ...PRESETS.reminder, ...PRESETS.task, ...PRESETS.chore];
export const msgLabel = (id) => (ALL.find((p) => p.id === id) || {}).label || 'From your partner';
export const isInfo = (id) => !!(ALL.find((p) => p.id === id) || {}).info;
export const defaultMsg = (kind) => ({ shopping: 'grab', reminder: 'forget', task: 'do', chore: 'do' })[kind] || 'forget';
export const firstName = (s) => String(s || '').trim().split(/\s+/)[0] || 'your partner';
const DAY = 864e5;

/** "just now", "5 min ago", "3 h ago", "yesterday", "2 days ago". */
export function ago(iso, now = Date.now()) {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (!Number.isFinite(s) || s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return s < 172800 ? 'yesterday' : `${Math.floor(s / 86400)} days ago`;
}

/** The newest nudge I sent about this item in the last day (what the item's line shows), or null. */
export function sentFor(list, kind, itemId, me, now = Date.now()) {
  let best = null;
  for (const n of list || []) {
    if (n.from_user !== me || n.kind !== kind || n.item_id !== String(itemId)) continue;
    if (now - Date.parse(n.created_at) > DAY) continue;
    if (!best || n.created_at > best.created_at) best = n;
  }
  return best;
}

/** The sender's line under an item: "Asked Sonya · just now" → "Sonya’s on it". */
export function senderLine(n, partner, now = Date.now()) {
  if (!n) return '';
  const p = firstName(partner);
  if (n.answer === 'on_it') return `${p}’s on it`;
  if (n.answer === 'got_it') return `${p} got it`;
  if (n.answer === 'cant') return `${p} can’t today`;
  if (n.answer === 'ok') return `${p} saw it`;
  return `${isInfo(n.msg) ? 'Told' : 'Asked'} ${p} · ${ago(n.created_at, now)}`;
}

/** Nudges waiting for me on Home: sent to me, not answered or dismissed, under a day old. Newest first. */
export function inbox(list, me, now = Date.now(), dismissed = []) {
  return (list || []).filter((n) => n.to_user === me && !n.answer && !n.seen_at && !dismissed.includes(n.id) && now - Date.parse(n.created_at) <= DAY)
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

/** How many I've sent in the last 24 hours (the server enforces the real limit). */
export const sentToday = (list, me, now = Date.now()) => (list || []).filter((n) => n.from_user === me && now - Date.parse(n.created_at) <= DAY).length;

/** The push / card text: "Can you grab this? Cranberry sauce · the Ocean Spray one". */
export const pushBody = (n) => `${msgLabel(n.msg)} ${n.item_title}${n.note ? ` · ${n.note}` : ''}`;

/** Tidy a note: one line, no control characters, at most 140. */
export const cleanNote = (s) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NOTE_MAX);
