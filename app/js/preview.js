/* ==========================================================================
   Hivora — Preview looks (0.87.0). Admin-only switch (Settings › Admin) for trying a new look on your own
   device before it goes to everyone. Per device (localStorage), nothing synced, nothing for other users.
   The look's styles live in their own file and only load while the switch is on.
   A pre-paint copy of applyPreview() sits in index.html so the page doesn't flash (its id list must match PREVIEWS).
   ========================================================================== */
export const PREVIEW_KEY = 'hivora:preview';
export const PREVIEWS = {
  bold: { name: 'Bold', css: 'preview-bold.css', note: 'Colour-coded tiles for each area, chunky numbers and tidier Money and Planner pages. Light and dark.' },   // 0.95.0
  ledger: { name: 'Ledger', css: 'preview-ledger.css', note: 'Soft cream look with pastel tiles and a half-circle spending gauge. Light mode only.', lightOnly: true },
};

export function previewId() {
  try { const v = localStorage.getItem(PREVIEW_KEY); return v && PREVIEWS[v] ? v : ''; } catch (_) { return ''; }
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

export function setPreview(id) {
  try { if (id && PREVIEWS[id]) localStorage.setItem(PREVIEW_KEY, id); else localStorage.removeItem(PREVIEW_KEY); } catch (_) { /* private mode: nothing saved */ }
  applyPreview();
}
