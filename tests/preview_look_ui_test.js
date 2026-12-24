// 0.87.0 Preview looks: an admin-only switch (Settings › Admin) that tries the "Ledger" look on this device only.
// Run: node tests/preview_look_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes/, (r) => r.abort());
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem('t-init')) { localStorage.setItem('daymate:theme', 'light'); sessionStorage.setItem('t-init', '1'); } } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);

  const signIn = (isAdmin, uid) => page.evaluate(async ({ isAdmin, uid }) => {
    const { session } = await import('./js/session.js');
    session.client = { rpc: async (name) => (name === 'is_admin' ? { data: isAdmin, error: null } : { data: null, error: { code: '42501', message: 'not_authorised' } }) };
    DAYMATE.Store.setSettings({ onboarded: true });
    DAYMATE.Account.authResolved = true; DAYMATE.Account.user = { id: uid, email: 'someone@example.com' };
    window.location.hash = '#/home'; await new Promise((r) => setTimeout(r, 50)); window.location.hash = '#/more';
  }, { isAdmin, uid });
  const state = () => page.evaluate(() => ({ attr: document.documentElement.dataset.preview || '', link: !!document.getElementById('previewCss'), saved: localStorage.getItem('hivora:preview') || '' }));

  // ---------- a normal user with a stale flag (e.g. set by hand) ----------
  await page.evaluate(() => localStorage.setItem('hivora:preview', 'ledger'));
  await signIn(false, 'user-1'); await page.waitForTimeout(500);
  let s = await state();
  ok('normal user: a stale Ledger flag is cleared when Settings checks (0.99.6: back to the default look)', !s.attr && !s.link && !s.saved, JSON.stringify(s));
  await page.evaluate(() => { location.hash = '#/more/admin'; }); await page.waitForTimeout(300);
  ok('normal user: no Preview looks switch anywhere', !(await page.$('[data-action="admin-preview"]')));

  // ---------- the admin ----------
  await page.evaluate(() => { DAYMATE.Account.user = null; location.hash = '#/home'; }); await page.waitForTimeout(100);
  await signIn(true, 'owner-1'); await page.waitForTimeout(500);
  await page.evaluate(() => { location.hash = '#/more/admin'; }); await page.waitForTimeout(500);
  const sw = '[data-action="admin-preview"][data-id="ledger"]'; const swBold = '[data-action="admin-preview"][data-id="bold"]';
  ok('admin: Preview looks switch shown, off', (await page.getAttribute(sw, 'aria-checked')) === 'false');
  ok('admin: off by default, nothing loaded', !(await state()).attr && !(await state()).link);
  await page.click(sw); await page.waitForTimeout(400);
  s = await state();
  ok('admin: switching on sets the look and loads its styles', s.attr === 'ledger' && s.link && s.saved === 'ledger', JSON.stringify(s));
  ok('admin: switch now reads on', (await page.getAttribute(sw, 'aria-checked')) === 'true');
  ok('admin: note says only this device', /Only on this device/.test(await page.textContent('#admPreviewNote')));
  const look = await page.evaluate(() => ({ bg: getComputedStyle(document.body).backgroundColor, card: getComputedStyle(document.querySelector('#view-more .card, .card') || document.body).backgroundColor }));
  ok('look: cream page background in light mode', look.bg === 'rgb(246, 243, 236)', look.bg);

  // ---------- reload: before-paint copy, styles after the app's own ----------
  // (on Home: after a reload the test's fake sign-in is gone, and Settings would rightly switch the preview off)
  await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(100);
  await page.reload(); await page.waitForFunction(() => window.DAYMATE);
  const order = await page.evaluate(() => { const ls = [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute('href')); return { attr: document.documentElement.dataset.preview, ls }; });
  ok('reload: preview stays on', order.attr === 'ledger');
  ok('reload: preview styles load after styles.css', order.ls.indexOf('preview-ledger.css') > order.ls.indexOf('styles.css') && order.ls.indexOf('styles.css') >= 0, order.ls.join(','));

  // ---------- Money: half gauge only while on and in light mode ----------
  const seedMoney = () => page.evaluate(() => {
    const S = DAYMATE.Store; const t = new Date(); const d = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-01`;
    S.setSettings({ onboarded: true });
    DAYMATE.Account.set({ user: { id: 'owner-1', email: 'a@b.c' }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false } });
    S.add('household', { kind: 'spend', title: 'Aldi', text: '', pence: 6000, cat: 'food', date: d });
    S.add('household', { kind: 'spend', title: 'Fuel', text: '', pence: 4000, cat: 'transport', date: d });
  });
  const openCats = async () => { await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(100); await page.evaluate(() => { location.hash = '#/money'; }); await page.waitForTimeout(500);
    await page.click('[data-action="mn-tab"][data-tab="expenses"]'); await page.waitForTimeout(300); await page.click('.mn-sub__btn[data-tab="budget"]').catch(() => {}); await page.waitForTimeout(400); };
  await seedMoney(); await openCats();
  const g = await page.evaluate(() => { const d = document.querySelector('.mn-donut'); const sl = [...document.querySelectorAll('.mn-slice')].map((c) => +c.getAttribute('stroke-dasharray').split(' ')[0]); return { half: d && d.classList.contains('mn-donut--half'), sum: sl.reduce((a, b) => a + b, 0), C: 2 * Math.PI * 84 }; });
  ok('money: half-circle gauge while the preview is on', g.half, JSON.stringify(g));
  ok('money: slices add up to half the circle', Math.abs(g.sum - g.C / 2) < 6, JSON.stringify(g));
  await page.evaluate(() => { localStorage.setItem('daymate:theme', 'dark'); document.documentElement.dataset.theme = 'dark'; });
  await openCats();
  ok('money: dark mode keeps the full doughnut (preview is light-only)', await page.evaluate(() => { const d = document.querySelector('.mn-donut'); return !!d && !d.classList.contains('mn-donut--half'); }));
  await page.evaluate(() => { localStorage.setItem('daymate:theme', 'light'); document.documentElement.dataset.theme = 'light'; });

  // ---------- 0.95.0 Bold look: one look at a time, light and dark ----------
  await signIn(true, 'owner-3'); await page.waitForTimeout(500);
  await page.evaluate(() => { location.hash = '#/more/admin'; }); await page.waitForTimeout(500);
  ok('admin: both looks listed', !!(await page.$(swBold)) && !!(await page.$(sw)));
  await page.click(swBold); await page.waitForTimeout(400);
  s = await state();
  ok('bold: switching it on replaces Ledger (one look at a time)', s.attr === 'bold' && s.saved === 'bold' && (await page.getAttribute('#previewCss', 'href')) === 'preview-bold.css', JSON.stringify(s));
  ok('bold: Ledger switch now off', (await page.getAttribute(sw, 'aria-checked')) === 'false' && (await page.getAttribute(swBold, 'aria-checked')) === 'true');
  await openCats();
  ok('bold: full doughnut (the half gauge is Ledger only)', await page.evaluate(() => { const d = document.querySelector('.mn-donut'); return !!d && !d.classList.contains('mn-donut--half'); }));
  await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(100); await page.evaluate(() => { location.hash = '#/money'; }); await page.waitForTimeout(500);
  await page.click('[data-action="mn-tab"][data-tab="overview"]').catch(() => {}); await page.waitForTimeout(400);
  const hero = await page.evaluate(() => { const h = document.querySelector('.mn-hero'); if (!h) return null; const d = h.querySelector('.mn-hero__day'); const kept = [...h.querySelectorAll('.mn-hero__big, .mn-hero__how, .mn-have, [data-action]')]; return { bg: getComputedStyle(h).backgroundColor, dayHidden: !d || getComputedStyle(d).display === 'none', kept: kept.length, keptVisible: kept.every((e) => getComputedStyle(e).display !== 'none') }; });
  ok('bold: Money hero is the green tile', hero && hero.bg === 'rgb(14, 124, 83)', JSON.stringify(hero));   // 0.96.0: deeper green so white text passes AA
  ok('bold: long explanation folded away; the number, details and every button still shown', hero && hero.dayHidden && hero.kept > 0 && hero.keptVisible, JSON.stringify(hero));
  await page.evaluate(() => { location.hash = '#/planner'; }); await page.waitForTimeout(600);
  ok('bold: Planner import button still there, moved to the end', await page.evaluate(() => { const i = document.querySelector('[data-wid="import"]'); const h = document.querySelector('[data-wid="head"]'); return !!i && !!i.querySelector('[data-action="ics-import"]') && getComputedStyle(i).order === '99' && i.getBoundingClientRect().top > h.getBoundingClientRect().top; }));
  await page.evaluate(() => { localStorage.setItem('daymate:theme', 'dark'); document.documentElement.dataset.theme = 'dark'; });
  await page.waitForTimeout(200);
  ok('bold: dark mode has its own page colour', (await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) === 'rgb(14, 14, 17)');
  await page.evaluate(() => { localStorage.setItem('daymate:theme', 'light'); document.documentElement.dataset.theme = 'light'; });
  await page.evaluate(() => { location.hash = '#/home'; }); await page.waitForTimeout(100);
  await page.reload(); await page.waitForFunction(() => window.DAYMATE);
  ok('bold: survives a reload, styles after styles.css', await page.evaluate(() => { const ls = [...document.querySelectorAll('link[rel="stylesheet"]')].map((l) => l.getAttribute('href')); return document.documentElement.dataset.preview === 'bold' && ls.indexOf('preview-bold.css') > ls.indexOf('styles.css'); }));
  await page.evaluate(async () => { const { setPreview } = await import('./js/preview.js'); setPreview('ledger'); });
  await seedMoney();   // the reload dropped the test's fake Premium

  // ---------- switching off ----------
  await signIn(true, 'owner-2'); await page.waitForTimeout(500);
  await page.evaluate(() => { location.hash = '#/more/admin'; }); await page.waitForTimeout(500);
  await page.click(sw); await page.waitForTimeout(300);
  s = await state();
  ok('admin: switching off removes the look and its styles (0.99.6 spec change: saved as "off" = classic look)', !s.attr && !s.link && (!s.saved || s.saved === 'off'), JSON.stringify(s));
  ok('off: normal page background again', (await page.evaluate(() => getComputedStyle(document.body).backgroundColor)) !== 'rgb(246, 243, 236)');
  await openCats();
  ok('off: full doughnut again', await page.evaluate(() => { const d = document.querySelector('.mn-donut'); return !!d && !d.classList.contains('mn-donut--half'); }));

  // ---------- signed out with the flag on ----------
  await page.evaluate(() => localStorage.setItem('hivora:preview', 'ledger'));
  await page.evaluate(async () => { const { setPreview } = await import('./js/preview.js'); setPreview('ledger'); DAYMATE.Account.user = null; DAYMATE.Account.authResolved = true; location.hash = '#/home'; await new Promise((r) => setTimeout(r, 50)); location.hash = '#/more'; });
  await page.waitForTimeout(400);
  s = await state();
  ok('signed out: the Ledger test look switches itself off', !s.attr && !s.saved, JSON.stringify(s));

  ok('no page errors', errors.length === 0, errors.join(' | '));
  const passed = results.filter(Boolean).length; console.log(`\npreview_look_ui: ${passed} passed, ${results.length - passed} failed`);
  await browser.close(); server.close(); process.exit(passed === results.length ? 0 : 1);
})();
