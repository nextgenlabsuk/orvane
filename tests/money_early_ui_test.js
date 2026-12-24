/* 0.100.2 Arrived early / Paid early (bank holidays), on the real app (fixed date Fri 18 Dec 2026, 10:00), same household as
   money_received_ui: Carer's allowance £86.45 every Friday (next: 25 Dec, Christmas), Energy £100 due 20 Dec, Wages on 1 Jan.
   Run: node tests/money_early_ui_test.js   (SHOTS=/dir saves screenshots) */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  -> ' + String(d).slice(0, 400)}`); };
const SHOTS = process.env.SHOTS || '';

async function boot(browser, vp, theme = 'dark') {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript((theme) => { const Base = window.Date, off = new Base('2026-12-18T10:00:00').getTime() - Base.now();
    class D extends Base { constructor(...a) { if (a.length) super(...a); else super(Base.now() + off); } static now() { return Base.now() + off; } } D.__orvaneFrozen = true; window.Date = D;
    try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false, at: '2026-12-01T00:00:00Z', v: 1 })); localStorage.setItem('daymate:theme', theme); } catch (_) {} }, theme);
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'warning' && /hook failed/.test(m.text())) errors.push(m.text()); });
  await page.goto(`http://localhost:${server.address().port}/`); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ name: 'Luke', onboarded: true }); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); setInterval(() => { const a = document.getElementById('app'); if (a) a.inert = false; }, 50);
    DAYMATE.Account.set({ user: { id: 'u1', email: 'a@b.c' }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false } });
    const S = DAYMATE.Store;
    const bill = (title, date, pence, done, bc) => { const b = S.add('reminders', { kind: 'bill', category: 'bills', repeat: '', important: false, time: '', note: '', done, title, date }); S.add('household', { kind: 'amount', title: b.id, text: '', pence, bc }); };
    bill('Rent', '2026-12-03', 60000, true, 'home'); bill('Energy', '2026-12-20', 10000, false, 'bills');
    S.add('household', { kind: 'income', title: 'Wages', text: '', pence: 150000, freq: 'monthly', date: '2026-12-01' });
    S.add('household', { kind: 'income', title: 'Carer’s allowance', text: '', pence: 8645, freq: 'weekly', date: '2026-12-04' });
    S.add('household', { kind: 'budget', title: 'food', text: '', pence: 30000 });
    S.add('household', { kind: 'spend', title: 'Aldi', text: '', cat: 'food', pence: 5000, date: '2026-12-05' }); });
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}
const go = async (page, h) => { await page.evaluate((h) => { location.hash = '#/x'; location.hash = h; }, h); await page.waitForTimeout(450); };
const txt = async (page, sel) => ((await page.textContent(sel).catch(() => '')) || '').replace(/\s+/g, ' ');
const ca = (page) => page.evaluate(() => DAYMATE.Store.state.household.find((i) => i.kind === 'income' && /Carer/.test(i.title)));
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); } };

(async () => {
  await new Promise((r) => server.listen(0, r));
  const browser = await require('playwright').chromium.launch();
  const { ctx, page, errors } = await boot(browser, { width: 390, height: 844 }, 'light');
  await go(page, '#/money');
  await page.evaluate(() => { const d = document.querySelector('.mn-tl__earlier'); if (d) d.open = true; });
  const rowSel = (t, d) => `.mn-tl__row[data-date="${d}"]:has(.mn-tl__title:text-is("${t}"))`;
  ok('Carer’s allowance due Fri 25 Dec (within 7 days) has Arrived early', await page.isVisible(`${rowSel('Carer’s allowance', '2026-12-25')} [data-action="mn-pay-got"]`));
  ok('Energy due 20 Dec has Paid early', await page.isVisible(`${rowSel('Energy', '2026-12-20')} [data-action="mn-paid"]`));
  ok('Wages on 1 Jan (more than 7 days off) has no early button', !(await page.$(`${rowSel('Wages', '2027-01-01')} .mn-early`)));
  ok('today’s pay (18 Dec, asked about already) has no early button', !(await page.$(`${rowSel('Carer’s allowance', '2026-12-18')} .mn-early`)));
  await shot(page, 'timeline-early');
  const before = await txt(page, '.mn-bal, .mn-hero');
  await page.click(`${rowSel('Carer’s allowance', '2026-12-25')} [data-action="mn-pay-got"]`); await page.waitForTimeout(400);
  const c = await ca(page);
  ok('Arrived early: 25 Dec recorded as arrived today (18 Dec) at £86.45', c.got && c.got['2026-12-25'] && c.got['2026-12-25'].d === '2026-12-18' && c.got['2026-12-25'].p === 8645, JSON.stringify(c.got));
  ok('toast says it was added, with Undo', /£86\.45 added to what you have/.test(await txt(page, '#toasts')));
  ok('the row now says Received and has no button', !(await page.$(`${rowSel('Carer’s allowance', '2026-12-25')} .mn-early`)) && /Received/.test(await txt(page, rowSel('Carer’s allowance', '2026-12-25'))));
  await page.click(`${rowSel('Energy', '2026-12-20')} [data-action="mn-paid"]`); await page.waitForTimeout(400);
  ok('Paid early: Energy ticked as paid', await page.evaluate(() => DAYMATE.Store.state.reminders.find((r) => r.title === 'Energy').done === true));
  await page.locator('#toasts > *', { hasText: 'Energy marked as paid' }).locator('button', { hasText: 'Undo' }).click(); await page.waitForTimeout(300);
  ok('Undo un-ticks it', await page.evaluate(() => DAYMATE.Store.state.reminders.find((r) => r.title === 'Energy').done === false));
  // Income › Landing in list
  await page.evaluate(() => { const S = DAYMATE.Store; const c = S.state.household.find((i) => /Carer/.test(i.title)); S.update('household', c.id, { got: {} }); });
  await go(page, '#/money');
  await page.evaluate(() => { const b = document.querySelector('.mn-tab[data-tab="income"], [data-action="mn-tab"][data-tab="income"]'); if (b) b.click(); });
  await page.waitForTimeout(400);
  const landing = '.mn-sec--landing .mn-pay[data-date="2026-12-25"]';
  ok('Income › Landing in: 25 Dec has Arrived early', await page.isVisible(`${landing} [data-action="mn-pay-got"]`), await txt(page, '.mn-sec--landing'));
  await shot(page, 'income-early');
  ok('no page errors', !errors.length, errors.join(' | '));
  await browser.close(); server.close();
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
