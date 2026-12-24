/* Hivora UI / theme / contrast matrix (22 Dec 2026). Not part of the test run: a tool for audits and before/after checks.
   Screenshots every route at 390x844 with simulated iPhone safe areas (top 47px, bottom 34px) in Day, Night and Auto
   (system light / dark), for every theme, opens the Orb, and records machine checks:
     orb      — visible content the floating Orb covers when the page is scrolled to the end
     clip     — text cut off without an ellipsis; emails wrapped mid-address
     ghost    — the page title drawn twice at the top while scrolled (sticky header)
     contrast — axe-core WCAG 2.2 AA colour-contrast violations (needs axe-core: AXE=/path/to/axe.min.js)
     radial   — each Orb item's PNG (icon visibility is measured from pixels by summarise.py)
   Run:  OUT=/home/claude/ui-matrix AXE=/tmp/axe/node_modules/axe-core/axe.min.js node tools/ui-audit/ui-matrix.cjs [--quick] [--only=palette1,palette2]
   Then: python3 tools/ui-audit/summarise.py $OUT   → report.md + contact sheets */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..', 'app');
const OUT = process.env.OUT || path.resolve('ui-matrix');
const AXE = process.env.AXE && fs.existsSync(process.env.AXE) ? fs.readFileSync(process.env.AXE, 'utf8') : '';
const QUICK = process.argv.includes('--quick');
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });

const SAFE = { top: 47, bottom: 34 };              // iPhone 14/15 portrait
const ROUTES = [
  ['home', '#/'], ['planner', '#/planner'], ['money', '#/money'], ['money-expenses', '#/money', 'expenses'], ['money-income', '#/money', 'income'],
  ['hh-overview', '#/household/overview'], ['hh-meals', '#/household/meals'], ['hh-shopping', '#/household/shopping'], ['hh-chores', '#/household/chores'],
  ['hh-helpers', '#/household/helpers'], ['hh-notes', '#/household/notes'], ['wellbeing', '#/wellbeing'], ['notifications', '#/notifications'], ['memory', '#/memory'],
  ['settings', '#/more'], ['set-account', '#/more/account'], ['set-appearance', '#/more/appearance'], ['set-display', '#/more/display'], ['set-navigation', '#/more/navigation'],
  ['set-notifications', '#/more/notifications'], ['set-ai', '#/more/ai'], ['set-privacy', '#/more/privacy'], ['set-help', '#/more/help'], ['set-displays', '#/more/displays'],
];
const KEY_ROUTES = ['home', 'planner', 'money', 'hh-shopping', 'settings'];
// [label, mode stored, colour scheme the phone reports]
const MODES = [['day', 'light', 'light'], ['night', 'dark', 'dark'], ['auto-light', 'auto', 'light'], ['auto-dark', 'auto', 'dark']];

async function boot(browser, mode, scheme, palette) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block', colorScheme: scheme });
  await ctx.addInitScript(() => { const Base = window.Date, off = new Base('2026-12-22T12:20:00').getTime() - Base.now();
    class D extends Base { constructor(...a) { if (a.length) super(...a); else super(Base.now() + off); } static now() { return Base.now() + off; } } window.Date = D;
    try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false, at: '2026-12-01T00:00:00Z', v: 1 })); } catch (_) {} });
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const page = await ctx.newPage(); const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${server.address().port}/`); await page.waitForFunction(() => window.DAYMATE && DAYMATE.Store);
  await page.addStyleTag({ content: `#authGate{display:none!important} :root{--safe-t:${SAFE.top}px!important;--safe-b:${SAFE.bottom}px!important}` });
  await page.evaluate(([mode, palette]) => {
    const S = DAYMATE.Store, iso = (d) => d.toISOString().slice(0, 10), today = new Date(), day = (n) => { const d = new Date(today); d.setDate(d.getDate() + n); return iso(d); };
    S.setSettings({ name: 'Luke', onboarded: true, personalisation: { ...(S.state.settings.personalisation || {}), mode, palette, accent: '', bg: 'default' } });
    DAYMATE.Account.set({ user: { id: 'u1', email: 'luke.haycock.household-organiser@example-mailbox.co.uk' }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false } });
    const ev = (title, date, time, extra = {}) => S.add('reminders', { kind: 'event', category: 'personal', repeat: '', important: false, time, note: '', done: false, title, date, ...extra });
    ev('Dentist appointment with Dr Patel (check-up and clean)', iso(today), '12:24'); ev('School pick-up', iso(today), '15:10'); ev('Swimming lesson', day(1), '17:30'); ev('Parents evening', day(3), '18:00');
    const bill = (title, date, pence, done) => { const b = S.add('reminders', { kind: 'bill', category: 'bills', repeat: 'monthly', important: false, time: '', note: '', done, title, date }); S.add('household', { kind: 'amount', title: b.id, text: '', pence, bc: 'bills' }); };
    bill('Council tax', day(-7), 14200, true); bill('EDF energy', day(2), 20271, false); bill('Phone contract', day(6), 2500, false);
    ['Book MOT', 'Pay school dinner money', 'Wrap the presents for the whole family before Christmas Eve'].forEach((t, i) => S.add('tasks', { title: t, done: false, due: i ? iso(today) : day(-1), priority: i === 0 ? 'high' : 'normal', note: '' }));
    S.add('household', { kind: 'income', title: 'Wages', text: '', pence: 165000, freq: 'monthly', date: day(-8) });
    S.add('household', { kind: 'budget', title: 'food', text: '', pence: 40000 }); S.add('household', { kind: 'spend', title: 'Aldi', text: '', cat: 'food', pence: 6420, date: day(-1) });
    ['Milk', 'Bread', 'Chilli beans', 'Jacket potatoes frozen', 'Fairy liquid', 'Bananas', 'Cheddar cheese', 'Washing-up gloves', 'Toilet roll', 'Orange juice'].forEach((n, i) => S.add('shopping', { name: n, quantity: i === 0 ? '2' : '', category: 'other', checked: i > 7 }));
    S.add('household', { kind: 'chore', title: 'Hoover the stairs', text: '', due: iso(today), repeat: 'weekly' });
    S.add('household', { kind: 'note', title: 'Wi-Fi password', text: 'Ask Sonya' });
    S.add('household', { kind: 'date', title: 'Sam’s birthday', text: '', date: day(5), repeat: 'yearly' });
    S.add('meals', { kind: 'plan', title: 'Chicken and chips', note: '', date: iso(today), slot: 'dinner', recipeId: '' });
    if (S.state.helpers !== undefined) S.add('helpers', { kind: 'child', name: 'Sam', emoji: '🦖', color: 'blue', goal: 10, prize: 'Toy car' });
  }, [mode, palette]);
  await page.waitForTimeout(400);
  return { ctx, page, errors };
}
const go = async (page, hash, tab) => {
  await page.evaluate(() => DAYMATE.Modal && document.querySelectorAll('.modal.is-open').forEach((m) => DAYMATE.Modal.close(m.id)));
  await page.evaluate((h) => { location.hash = '#/x'; location.hash = h; window.scrollTo(0, 0); }, hash); await page.waitForTimeout(500);
  if (tab) { await page.evaluate((t) => { const b = document.querySelector(`#view-money [data-action="mn-tab"][data-tab="${t}"]`); if (b) b.click(); }, tab); await page.waitForTimeout(350); }
};

/* Everything measured inside the page. */
const INSPECT = () => {
  const vis = (el) => { const s = getComputedStyle(el); if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity < 0.05) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const anc = (el) => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.05) return false; } return true; };
  const name = (el) => { let s = el.tagName.toLowerCase(); if (el.id) s += `#${el.id}`; const c = [...el.classList].slice(0, 2).join('.'); if (c) s += `.${c}`; const p = el.parentElement && el.parentElement.closest('[class]'); if (p && p !== el) s = `${p.tagName.toLowerCase()}.${[...p.classList][0] || ''} > ${s}`; return s; };
  const txt = (el) => (el.innerText || el.value || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 50);
  const view = document.querySelector('main .view:not([hidden]), .view.is-active, main') || document.body;
  const leaves = [...view.querySelectorAll('*')].filter((el) => !el.closest('.orb, .modal, .toast, #toastHost, [aria-hidden="true"]') && vis(el) && anc(el) && (el.matches('a, button, input, select, textarea, [role="button"]') || [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())));
  const out = { orb: [], clip: [], email: [], ellipsis: 0 };
  // clipping (checked at the top of the page)
  for (const el of leaves) {
    const s = getComputedStyle(el);
    if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && s.overflowX !== 'visible' && !el.matches('input, select, textarea')) { if (s.textOverflow === 'ellipsis' || +s.webkitLineClamp > 0) out.ellipsis++; else out.clip.push(`${name(el)} “${txt(el)}”`); }
    if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(el.textContent || '') && el.children.length === 0) { const range = document.createRange(); range.selectNodeContents(el); const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))); if (lines.size > 1) out.email.push(`${name(el)} wraps over ${lines.size} lines`); }
  }
  return out;
};
const ORB_CHECK = () => {
  const vis = (el) => { const s = getComputedStyle(el); if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity < 0.05) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const anc = (el) => { for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.05) return false; } return true; };
  const btn = document.querySelector('.orb__btn'); if (!btn || !vis(btn) || !anc(btn)) return { orb: null, hits: [] };
  const o = btn.getBoundingClientRect(), pad = 6;
  const name = (el) => { let s = el.tagName.toLowerCase(); const c = [...el.classList].slice(0, 2).join('.'); if (c) s += `.${c}`; const p = el.parentElement && el.parentElement.closest('[class]'); if (p) s = `${p.tagName.toLowerCase()}.${[...p.classList][0] || ''} > ${s}`; return s; };
  const view = document.querySelector('main') || document.body;
  const hits = [...view.querySelectorAll('*')].filter((el) => !el.closest('.orb, .modal, .toast, #toastHost, .feedbackfoot, .ffoot, [aria-hidden="true"]') && vis(el) && anc(el) && (el.matches('a, button, input, [role="button"]') || [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())))
    .filter((el) => { const r = el.getBoundingClientRect(); return r.bottom > o.top - pad && r.top < o.bottom + pad && r.right > o.left - pad && r.left < o.right + pad; })
    .map((el) => `${name(el)} “${(el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 40)}”`);
  return { orb: { top: Math.round(o.top), bottom: Math.round(o.bottom) }, hits: [...new Set(hits)] };
};
const GHOST = () => {
  const h = document.querySelector('.topbar h1, .topbar__title, h1'); const title = (h && h.textContent || '').trim();
  const t = document.querySelector('.sp-top h1, .sp-top__title') ;
  const items = [...document.querySelectorAll('h1, h2, .topbar__title, .sp-top__title, .topbar *')].filter((el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.top < 150 && r.bottom > 0 && r.height > 0 && s.visibility !== 'hidden' && +s.opacity > 0.05 && el.children.length === 0 && /\S/.test(el.textContent); })
    .map((el) => ({ t: el.textContent.trim().slice(0, 30), top: Math.round(el.getBoundingClientRect().top), sel: `${el.tagName.toLowerCase()}.${[...el.classList][0] || ''}`, op: getComputedStyle(el).opacity, filter: getComputedStyle(el).filter }));
  const seen = {}; items.forEach((i) => { seen[i.t] = (seen[i.t] || 0) + 1; });
  return { items, doubled: Object.keys(seen).filter((k) => seen[k] > 1 && k.length > 2) };
};

(async () => {
  fs.mkdirSync(path.join(OUT, 'shots'), { recursive: true }); fs.mkdirSync(path.join(OUT, 'orb'), { recursive: true });
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch();
  const { PALETTE_IDS } = await import(path.join(ROOT, 'js', 'look-logic.js'));
  const palettes = ONLY.length ? ONLY : PALETTE_IDS;
  const full = new Set(['default', 'graphite', 'bento']);
  const rows = [];
  for (const palette of palettes) {
    for (const [label, mode, scheme] of MODES) {
      const isFull = full.has(palette) && !QUICK;
      if (!isFull && label.startsWith('auto')) continue;                 // other themes: Day + Night on the key screens
      const { ctx, page, errors } = await boot(browser, mode, scheme, palette);
      const applied = await page.evaluate(() => ({ theme: document.documentElement.dataset.theme, palette: document.documentElement.dataset.palette }));
      for (const [id, hash, tab] of ROUTES) {
        if (!isFull && !KEY_ROUTES.includes(id)) continue;
        const tag = `${palette}__${label}__${id}`;
        try {
          await go(page, hash, tab);
          const r = { palette, mode: label, route: id, applied, ...(await page.evaluate(INSPECT)) };
          await page.screenshot({ path: path.join(OUT, 'shots', `${tag}__top.jpg`), type: 'jpeg', quality: 70 });
          if (AXE && (isFull || id === 'home' || id === 'settings')) {
            if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ content: AXE });
            r.contrast = await page.evaluate(async () => { const res = await axe.run(document.querySelector('main') || document, { runOnly: ['color-contrast'], resultTypes: ['violations'] });
              return (res.violations[0] ? res.violations[0].nodes : []).map((n) => { const d = (n.any[0] || {}).data || {}; return { sel: n.target.join(' '), fg: d.fgColor, bg: d.bgColor, ratio: d.contrastRatio, need: d.expectedContrastRatio, text: (n.html || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) }; }); });
          }
          // scrolled: sticky header ghosting, then the end of the page for the Orb
          await page.evaluate(() => window.scrollTo(0, 420)); await page.waitForTimeout(250);
          r.ghost = await page.evaluate(GHOST);
          if (id.startsWith('set') || id === 'settings') await page.screenshot({ path: path.join(OUT, 'shots', `${tag}__scrolled.jpg`), type: 'jpeg', quality: 70, clip: { x: 0, y: 0, width: 390, height: 260 } });
          await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight)); await page.waitForTimeout(450);
          Object.assign(r, await page.evaluate(ORB_CHECK));
          await page.screenshot({ path: path.join(OUT, 'shots', `${tag}__end.jpg`), type: 'jpeg', quality: 70 });
          rows.push(r);
        } catch (e) { rows.push({ palette, mode: label, route: id, error: String(e.message || e).slice(0, 200) }); }
      }
      // the radial Orb menu, open, over Home
      try {
        await go(page, '#/');
        await page.evaluate(() => { const b = document.querySelector('.orb__btn'); if (b) b.click(); }); await page.waitForTimeout(700);
        await page.screenshot({ path: path.join(OUT, 'orb', `${palette}__${label}__open.png`) });
        const items = await page.$$('.orb__item');
        const info = [];
        for (let i = 0; i < items.length; i++) {
          const d = await items[i].evaluate((el) => { const s = getComputedStyle(el), svg = el.querySelector('svg'), use = svg && svg.querySelector('use'), href = use && (use.getAttribute('href') || use.getAttribute('xlink:href'));
            const ss = svg ? getComputedStyle(svg) : {}; const r = el.getBoundingClientRect(), b = svg ? svg.getBoundingClientRect() : { width: 0 };
            return { id: el.dataset.orb, bg: s.backgroundColor, bgImage: s.backgroundImage.slice(0, 60), color: s.color, stroke: ss.stroke, fill: ss.fill, svgW: Math.round(b.width), href, sym: !!(href && document.querySelector(href)), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), backdrop: s.backdropFilter || s.webkitBackdropFilter, opacity: s.opacity }; });
          await items[i].screenshot({ path: path.join(OUT, 'orb', `${palette}__${label}__${d.id}.png`) }).catch(() => {});
          info.push(d);
        }
        rows.push({ palette, mode: label, route: 'orb-open', applied, radial: info });
      } catch (e) { rows.push({ palette, mode: label, route: 'orb-open', error: String(e.message || e).slice(0, 200) }); }
      if (errors.length) rows.push({ palette, mode: label, route: 'page-errors', errors });
      await ctx.close();
      process.stdout.write(`${palette} ${label} done\n`);
      fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(rows, null, 1));
    }
  }
  await browser.close(); server.close();
  console.log(`\n${rows.length} rows → ${path.join(OUT, 'results.json')}`);
})().catch((e) => { console.error(e); process.exit(1); });
