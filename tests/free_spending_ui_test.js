// 0.96.0 (decision 2): logging spending is free; chart, budgets and past months stay Premium. Run: node tests/free_spending_ui_test.js
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  <- ' + d}`); };
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  // 0.67.0: these checks put bills a few days either side of today, so they only work mid-month. Pin the page's date
  // (on top of run-all's 2 Dec clock, if it's there) so they pass or fail on the code, not on the calendar.
  await ctx.addInitScript((when) => { const Base = window.Date, off = new Base(when).getTime() - Base.now();
    class D extends Base { constructor(...a) { if (a.length) super(...a); else super(Base.now() + off); } static now() { return Base.now() + off; } }
    D.__orvaneFrozen = true; window.Date = D; }, '2026-12-10T12:00:00');
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  await ctx.route(/open-meteo|postcodes\.io/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); localStorage.setItem('daymate:theme', 'dark'); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ name: 'Alex', onboarded: true }); const g = document.getElementById('authGate'); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); setInterval(() => { const a = document.getElementById('app'); if (a) a.inert = false; }, 50); }); await page.waitForTimeout(500);
  const go = async (h) => { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(500); };
  const hero = async () => (await page.textContent('#view-money .mn-hero__big')).trim();
  // a free account with pay that has arrived and a bill still to pay
  await page.evaluate(() => { const S = DAYMATE.Store;
    DAYMATE.Account.set({ user: { id: 'u1', email: 'a@b.c' }, entitlement: { plan: 'free', status: 'none', currentPeriodEnd: null, source: '', willRenew: false } });
    S.add('household', { kind: 'income', title: 'Wages', text: '', pence: 150000, freq: 'monthly', date: '2026-12-01' });
    S.add('reminders', { title: 'Rent', kind: 'bill', date: '2026-12-20', time: '', note: '', category: 'bills', repeat: '', important: false }); });
  await go('#/money');
  ok('free: Overview has "Spending this month" with Add spending', !!(await page.$('#mnFreeSpend [data-action="mn-spend-new"]')) && /Spending this month/.test(await page.textContent('#mnFreeSpend')));
  ok('free: still exactly one Premium advert on the page', (await page.$$('#view-money [data-action="open-premium"]')).length === 1);
  const before = await hero();
  ok('free: You have now starts at £1,500.00', before === '£1,500.00', before);
  await page.click('#mnFreeSpend [data-action="mn-spend-new"]'); await page.waitForTimeout(400);
  ok('free: Add spending opens (not the Premium sheet)', await page.isVisible('#mnSpForm') && !(await page.isVisible('#m-premium')));
  await page.fill('#mnSpAmount', '42.50'); await page.selectOption('#mnSpCat', 'food'); await page.fill('#mnSpNote', 'Aldi');
  await page.evaluate(() => document.getElementById('mnSpForm').requestSubmit()); await page.waitForTimeout(600);
  ok('free: the spending is saved', await page.evaluate(() => DAYMATE.Store.state.household.some((h) => h.kind === 'spend' && h.pence === 4250 && h.title === 'Aldi')));
  const after = await hero();
  ok('free: You have now takes it off (£1,457.50)', after === '£1,457.50', after);
  const card = await page.textContent('#mnFreeSpend');
  ok('free: the card lists it with the month total', /Aldi/.test(card) && /-£42\.50/.test(card), card.slice(0, 200));
  await page.click('#mnFreeSpend [data-action="mn-spend-edit"]'); await page.waitForTimeout(400);
  ok('free: tapping it opens Edit spending', /Edit spending/.test(await page.textContent('#mnSpTitle')) && (await page.inputValue('#mnSpAmount')) === '42.50');
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  // Today card and Settings follow the same figure
  await go('#/home');
  ok('free: the Today card shows the same £1,457.50', /£1,457\.50/.test(await page.textContent('#view-home')));
  // Categories and Transactions stay Premium
  await go('#/money'); await page.click('[data-action="mn-tab"][data-tab="expenses"]'); await page.waitForTimeout(300);
  await page.click('.mn-sub__btn[data-tab="budget"]').catch(() => {}); await page.waitForTimeout(300);
  ok('free: Categories (chart, budgets) is still Premium', !(await page.$('#view-money .mn-donut')) && !!(await page.$('#view-money [data-action="open-premium"]')));
  // (+) Spending works for free users too
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  await page.evaluate(() => { const b = document.createElement('button'); b.dataset.action = 'qa-open'; document.body.appendChild(b); b.click(); b.remove(); });
  await page.waitForTimeout(400);
  await page.click('#qaGrid [data-tile="spend"]'); await page.waitForTimeout(600);
  ok('free: (+) Spending opens Add spending, not Premium', await page.isVisible('#mnSpForm') && !(await page.isVisible('#m-premium')));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  const passed = results.filter(Boolean).length; console.log(`\nfree_spending_ui: ${passed} passed, ${results.length - passed} failed`);
  await browser.close(); server.close(); process.exit(passed === results.length ? 0 : 1);
})();
