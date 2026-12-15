/* ==========================================================================
   Hivora — Display & Accessibility (0.70.0): display size, text size and compact mode.
   Per device (localStorage 'daymate:display'), works signed out and offline, free for everyone.
   It only sets three numbers on <html>: --ui (display size), --ui-text (text size) and --ui-space (compact mode).
   Every size in styles.css / assistant.css is a multiple of --px / --fpx / --spx built from them, so the whole app
   re-lays itself out at the new size (no transform or zoom). The inline script at the top of index.html applies the
   same numbers before first paint (keep it in step with clean() and vars() below).
   ========================================================================== */
export const KEY = 'daymate:display';
export const MIN = 80, MAX = 130, STEP = 5, DEFAULT_SIZE = 100;
/** [id, label, factor] */
export const TEXT_SIZES = [['s', 'Smaller', 0.9], ['m', 'Default', 1], ['l', 'Larger', 1.15], ['xl', 'Extra large', 1.3]];
export const COMPACT_SPACE = 0.75;
/** Like Display Zoom on iPhone: the layout always keeps at least this many points of width, so on a narrow phone the
 *  biggest display sizes are capped (390px wide at 130% = 300). Text size still applies on top. */
export const MIN_LAYOUT_W = 300;
/** On a desktop-width screen (≥ 900px, the desktop layout) the layout keeps at least 900 points, so the sidebar layout
 *  never gets squeezed: 1280px allows the full 130%, a 1024px window about 114%. */
export const DESKTOP_W = 900;
/** The display size actually used on a screen this wide (%, not rounded to steps). */
export const effectiveSize = (size, width) => (width > 0 ? Math.min(size, Math.max(100, (width / (width >= DESKTOP_W ? DESKTOP_W : MIN_LAYOUT_W)) * 100)) : size);
export const DEFAULTS = Object.freeze({ size: DEFAULT_SIZE, text: 'm', compact: false });

/** Any stored or typed value → a valid setting (display size rounded to the 5% steps, 80–130). */
export function clean(o) {
  const src = o && typeof o === 'object' ? o : {};
  let size = Math.round(Number(src.size) / STEP) * STEP;
  if (!Number.isFinite(size)) size = DEFAULT_SIZE;
  size = Math.min(MAX, Math.max(MIN, size));
  const text = TEXT_SIZES.some(([k]) => k === src.text) ? src.text : 'm';
  return { size, text, compact: src.compact === true };
}
export const isDefault = (o) => { const c = clean(o); return c.size === DEFAULT_SIZE && c.text === 'm' && !c.compact; };
/** The CSS custom properties for a setting. */
export function vars(o, width = 0) {
  const c = clean(o), t = TEXT_SIZES.find(([k]) => k === c.text), eff = effectiveSize(c.size, width);
  return { '--ui': String(Math.round(eff * 10) / 1000), '--ui-text': String(t[2]), '--ui-space': String(c.compact ? COMPACT_SPACE : 1) };
}
/** The small-phone layouts (CSS max-width 380 / 360 / 340) follow the width the layout really has: screen ÷ display size. */
export const NARROW = [380, 360, 340];
export const narrowFlags = (o, width) => { if (!(width > 0)) return []; const lw = width / (effectiveSize(clean(o).size, width) / 100); return NARROW.filter((n) => lw <= n + 0.01); };
/** Big enough that a few rows of tabs / figures should wrap or scroll rather than squeeze (display × text ≥ 1.15). */
export const isBig = (o, width = 0) => { const c = clean(o); return (effectiveSize(c.size, width) / 100) * TEXT_SIZES.find(([k]) => k === c.text)[2] >= 1.15; };
export const textLabel = (k) => (TEXT_SIZES.find(([id]) => id === k) || TEXT_SIZES[1])[1];
/** "100%", "Larger text", "Compact": a short summary for the Settings row. */
export function summary(o) {
  const c = clean(o), bits = [`${c.size}%`];
  if (c.text !== 'm') bits.push(`${textLabel(c.text)} text`);
  if (c.compact) bits.push('Compact');
  return bits.join(' · ');
}

let mem = null;   // keeps the choice working this session when storage is blocked
export function read() {
  if (mem) return mem;
  try { return clean(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch (_) { return clean(null); }
}
/** Put the setting on the page now (no reload, nothing re-rendered). */
export function apply(o, root = typeof document !== 'undefined' ? document.documentElement : null) {
  if (!root) return;
  const w = typeof window !== 'undefined' ? window.innerWidth : 0, c = clean(o), v = vars(c, w);
  for (const k of Object.keys(v)) root.style.setProperty(k, v[k]);
  root.dataset.uiSize = String(c.size); root.dataset.uiText = c.text;
  if (c.compact) root.dataset.compact = ''; else delete root.dataset.compact;
  if (isBig(c, w)) root.dataset.uiBig = ''; else delete root.dataset.uiBig;
  const nf = narrowFlags(c, w); for (const n of NARROW) { if (nf.includes(n)) root.dataset[`uiLt${n}`] = ''; else delete root.dataset[`uiLt${n}`]; }
}
/** Save and apply. Tells the rest of the app (a few screens measure their layout). */
export function save(o) {
  const c = clean(o); mem = c;
  try { if (isDefault(c)) localStorage.removeItem(KEY); else localStorage.setItem(KEY, JSON.stringify(c)); } catch (_) { /* storage blocked: lasts until reload */ }
  apply(c);
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('daymate:uiscale', { detail: c }));
  return c;
}

export function initUiScale() {
  apply(read());
  // the cap on narrow screens depends on the width: follow rotation / window resizes
  let t = 0; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => apply(read()), 120); });
  // another tab changed it: follow
  window.addEventListener('storage', (e) => { if (e.key === KEY) { mem = null; apply(read()); window.dispatchEvent(new CustomEvent('daymate:uiscale', { detail: read() })); } });
}
