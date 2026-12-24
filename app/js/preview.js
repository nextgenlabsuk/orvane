/* ==========================================================================
   Hivora — Preview looks (0.87.0). Admin-only switch (Settings › Admin) for trying a new look on your own
   device before it goes to everyone. Per device (localStorage), nothing synced, nothing for other users.
   The look's styles live in their own file and only load while the switch is on.
   A pre-paint copy of applyPreview() sits in index.html so the page doesn't flash (its id list must match PREVIEWS).
   ========================================================================== */
export const PREVIEW_KEY = 'hivora:preview';
/* 0.99.6: Bold is the look for everyone. Nothing saved = Bold; 'off' = the classic look (Settings › Appearance › Bold look);
   'ledger' = the admin-only Ledger test look. Automated test browsers keep the classic look unless a test turns Bold on,
   so the existing screen tests keep checking the same page (preview_look_ui / bold_default_ui test Bold itself). */
export const DEFAULT_LOOK = 'bold';
export const ADMIN_ONLY = ['ledger'];
const automated = () => { try { return !!navigator.webdriver && localStorage.getItem('hivora:boldInTests') !== '1'; } catch (_) { return false; } };
export const PREVIEWS = {
  bold: { name: 'Bold', css: 'preview-bold.css', note: 'Colour-coded tiles for each area, chunky numbers and tidier Money and Planner pages. Light and dark.' },   // 0.95.0
  ledger: { name: 'Ledger', css: 'preview-ledger.css', note: 'Soft cream look with pastel tiles and a half-circle spending gauge. Light mode only.', lightOnly: true },
};

export function previewId() {
  let v = null;
  try { v = localStorage.getItem(PREVIEW_KEY); } catch (_) { /* private mode: the default look */ }
  if (v === 'off') return '';
  if (v && PREVIEWS[v]) return v;
  return automated() ? '' : DEFAULT_LOOK;
}
export const previewOn = (id) => previewId() === id;

/** Put the page in step with the saved choice (attribute on <html> + the look's stylesheet). */
export function applyPreview() {
  const id = previewId(); const r = document.documentElement;
  const old = document.getElementById('previewCss');
  if (!id) { delete r.dataset.preview; if (old) old.remove(); return; }
  r.dataset.preview = id;
  if (!old || old.dataset.id !== id) {
    if (old) old.remove();
    const l = document.createElement('link'); l.id = 'previewCss'; l.rel = 'stylesheet'; l.href = PREVIEWS[id].css; l.dataset.id = id;
    document.head.appendChild(l);
  }
}

/** Forget the saved choice: back to the default look (Bold). */
export function resetPreview() { try { localStorage.removeItem(PREVIEW_KEY); } catch (_) { /* nothing saved anyway */ } applyPreview(); }

/** id: a look, or '' for the classic look. Choosing the default (Bold) clears the saved choice, so a later default reaches this device too. */
export function setPreview(id) {
  try {
    if (id === DEFAULT_LOOK && !automated()) localStorage.removeItem(PREVIEW_KEY);
    else if (id && PREVIEWS[id]) localStorage.setItem(PREVIEW_KEY, id);
    else localStorage.setItem(PREVIEW_KEY, 'off');
  } catch (_) { /* private mode: nothing saved */ }
  applyPreview();
}
