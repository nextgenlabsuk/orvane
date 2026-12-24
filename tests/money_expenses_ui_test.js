// 0.66.0 Money › Expenses: Categories (doughnut + Spending by category), Transactions, Bills; free vs Premium; month switching. Run: node tests/money_expenses_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const premium = () => DAYMATE.Account.set({ user: { id: 'u1', email: 'a@b.c' }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false } });
async function open(browser, base, { width = 390, theme = 'dark', prem = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: width < 700 }); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  await ctx.addInitScript((t) => { localStorage.setItem('daymate:theme', t); }, theme);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate((prem) => {
    const { Store } = DAYMATE; Store.setSettings({ onboarded: true, name: 'Luke' }); DAYMATE.Modal.close('m-welcome');
    if (prem) DAYMATE.Account.set({ user: { id: 'u1', email: 'a@b.c' }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false } });
    const t = DAYMATE.helpers.todayStr(), ym = t.slice(0, 7), last = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
    const pm = (() => { const d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })();
    const bill = (title, d, p, bc, done) => { const r = Store.add('reminders', { title, kind: 'bill', category: 'bills', repeat: '', important: false, date: `${ym}-${d}`, time: '', note: '', done }); Store.add('household', { kind: 'amount', title: r.id, text: '', pence: p, bc }); };
    bill('Rent', '01', 47500, 'home', true); bill('Energy', '01', 20271, 'bills', true); bill('Water', String(last).padStart(2, '0'), 3800, 'bills', false);
    const sp = (title, p, cat, date = `${ym}-01`) => Store.add('household', { kind: 'spend', title, text: '', pence: p, cat, date });
    sp('Aldi', 8640, 'food'); sp('Fuel', 4500, 'transport'); sp('Cinema', 2380, 'fun'); sp('Last month shop', 10000, 'food', `${pm}-10`);
    [['food', 40000], ['fun', 2000]].forEach(([c, p]) => Store.add('household', { kind: 'budget', title: c, text: '', pence: p }));
    window.location.hash = '#/money';
  }, prem);
  await page.waitForSelector('#view-money .mn-tab[data-tab="expenses"]', { timeout: 60000 }); await page.waitForTimeout(300);
  return { ctx, page, errors };
}
const tab = (page, t) => page.click(`[data-action="mn-tab"][data-tab="${t}"]`).then(() => page.waitForTimeout(250));
const money = (s) => Number(String(s).replace(/[^0-9.]/g, '')) * 100;
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  let { ctx, page, errors } = await open(browser, base);
  const tabs = await page.$$eval('#view-money .mn-tab', (b) => b.map((x) => x.dataset.tab).join());
  ok('Money tabs: Overview, Expenses, Income', tabs === 'overview,expenses,income', tabs);
  await tab(page, 'expenses');
  ok('Expenses opens on Categories with Premium', await page.isVisible('.mn-sub__btn[data-tab="budget"].is-on') && await page.isVisible('.mn-tab[data-tab="expenses"].is-on'));
  ok('Expenses has Categories, Transactions, Bills and (0.99.3, spec change) Receipts', (await page.$$eval('.mn-sub__btn', (b) => b.map((x) => x.dataset.tab).join())) === 'budget,tx,bills,receipts');
  // chart and categories reconcile with the data
  const total = 47500 + 20271 + 8640 + 4500 + 2380;
  ok('doughnut middle shows the month total', money(await page.textContent('.mn-donut__mid b')) === total, await page.textContent('.mn-donut__mid b'));
  ok('one slice per category with spending (5)', (await page.$$('.mn-slice')).length === 5);
  const rows = await page.$$eval('.mn-cat', (r) => r.map((x) => ({ cat: x.dataset.cat, amt: x.querySelector('.mn-cat__amt b').textContent, pct: x.querySelector('.mn-cat__amt small').textContent })));
  ok('all 8 categories listed, biggest first, zeros last', rows.length === 8 && rows.slice(0, 4).map((r) => r.cat).join() === 'home,bills,food,transport' && rows[4].cat === 'fun', rows.map((r) => r.cat).join());
  ok('category amounts add up to the total', rows.reduce((n, r) => n + money(r.amt), 0) === total);
  ok('percentages from the data (Home 57%, Transport 5.4%)', rows[0].pct === '57%' && rows[3].pct === '5.4%', JSON.stringify(rows.slice(0, 4)));
  ok('legend shows the same percentages', (await page.textContent('.mn-legend__i[data-cat="home"] em')) === '57%');
  ok('header says how many categories', /8 categories/.test(await page.textContent('.mn-sec--cats .section__head')));
  ok('over budget is flagged (Fun £23.80 of £20)', /£3\.80 over budget/.test(await page.textContent('.mn-cat[data-cat="fun"]')) && await page.evaluate(() => document.querySelector('.mn-cat[data-cat="fun"]').classList.contains('mn-cat--over')));
  ok('comparison with last month (logged spending there)', /more than|less than|Same as/.test(await page.textContent('.mn-donut__mid')), await page.textContent('.mn-donut__mid'));
  // tapping a slice
  await page.click('.mn-legend__i[data-cat="food"]'); await page.waitForTimeout(200);
  ok('tapping a slice shows that category in the middle', /Food & drink/.test(await page.textContent('.mn-donut__mid')) && money(await page.textContent('.mn-donut__mid b')) === 8640 && !!(await page.$('.mn-slice.is-on[data-cat="food"]')));
  await page.click('.mn-chart__open'); await page.waitForTimeout(250);
  ok('"See … transactions" opens that category', await page.isVisible('.mn-sub__btn[data-tab="tx"].is-on') && /Aldi/.test(await page.textContent('.mn-sec--spend')) && !/Fuel/.test(await page.textContent('.mn-sec--spend')));
  await page.click('.mn-txcat [data-action="mn-cat-open"][data-cat=""]'); await page.waitForTimeout(250);
  ok('All categories shows every transaction, by day', (await page.$$('.mn-sec--spend .mn-tx')).length === 5 && (await page.$$('.mn-day')).length >= 1);
  ok('paid bills are tagged Bill; due bills sit under Still due', /Rent Bill/.test((await page.textContent('.mn-sec--spend')).replace(/\s+/g, ' ')) && /Water/.test(await page.textContent('.mn-sec--txdue')));
  // 0.67.0 (Luke, 15 Dec): an overall amount left to pay on Transactions
  ok('Still due shows the total left to pay (£38.00)', /£38\.00 left to pay/.test(await page.textContent('.mn-sec--txdue .section__head')), await page.textContent('.mn-sec--txdue .section__head'));
  ok('summary card shows Still to pay £38.00 · 1 bill', /Still to pay\s*£38\.00/.test((await page.textContent('.mn-sum__due')).replace(/\s+/g, ' ')) && /1 bill with an amount, by/.test(await page.textContent('.mn-sum__due')) /* 0.73.0 (spec change) */, await page.textContent('.mn-sum__due'));
  if (process.env.SHOTS) { fs.mkdirSync(process.env.SHOTS, { recursive: true }); await page.evaluate(() => { const c = document.getElementById('consentBanner'); if (c) c.remove(); }); await page.screenshot({ path: path.join(process.env.SHOTS, 'transactions-still-due.png'), fullPage: true }); }
  const sum = await page.$$eval('.mn-sum strong', (s) => s.map((x) => x.textContent));
  ok('Transactions summary: total, logged, bills paid', money(sum[0]) === total && sum[1] === '3' && sum[2] === '2', sum.join());
  // month switching
  await tab(page, 'budget');
  await page.click('[data-action="mn-month"][data-n="-1"]'); await page.waitForTimeout(300);
  ok('previous month: chart shows only that month', money(await page.textContent('.mn-donut__mid b')) === 10000 && (await page.$$('.mn-slice')).length === 1);
  await page.click('[data-action="mn-month"][data-n="-1"]'); await page.waitForTimeout(300);
  ok('a month with nothing: empty chart with a hint', (await page.$$('.mn-slice')).length === 0 && /Nothing yet this month/.test(await page.textContent('.mn-donut__mid')) && await page.isVisible('.mn-chart__empty'));
  await page.click('[data-action="mn-month"][data-n="1"]'); await page.click('[data-action="mn-month"][data-n="1"]'); await page.waitForTimeout(300);
  // Bills still there
  await tab(page, 'bills');
  ok('Bills view is the old Bills page (Mark paid, Add a bill)', !!(await page.$('.mn-page[data-tab="bills"] [data-action="mn-add"]')) && /Water/.test(await page.textContent('.mn-page[data-tab="bills"]')));
  await tab(page, 'overview'); await tab(page, 'expenses');
  ok('Expenses remembers the last view (Bills)', await page.isVisible('.mn-sub__btn[data-tab="bills"].is-on'));
  ok('no sideways scroll (phone, dark)', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  ok('no page errors (Premium)', errors.length === 0, errors.join(' | '));
  await ctx.close();

  // free plan: lands on Bills, Categories shows one Premium card
  ({ ctx, page, errors } = await open(browser, base, { prem: false, theme: 'light' }));
  await tab(page, 'expenses');
  ok('free: Expenses opens on Bills', await page.isVisible('.mn-sub__btn[data-tab="bills"].is-on'));
  await tab(page, 'budget');
  ok('free: Categories is one Premium card, no chart', (await page.$$('#view-money [data-action="open-premium"]')).length === 1 && !(await page.$('.mn-donut')));
  await tab(page, 'tx');
  ok('free: Transactions is one Premium card, no list', (await page.$$('#view-money [data-action="open-premium"]')).length === 1 && !(await page.$('.mn-tx')));
  ok('no sideways scroll (phone, light)', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  ok('no page errors (free)', errors.length === 0, errors.join(' | '));
  await ctx.close();

  // desktop
  ({ ctx, page, errors } = await open(browser, base, { width: 1280 }));
  await tab(page, 'expenses'); await tab(page, 'budget');
  const dz = await page.evaluate(() => { const d = document.querySelector('.mn-donut').getBoundingClientRect(), l = document.querySelector('.mn-legend').getBoundingClientRect(); return { side: l.left >= d.right - 1, w: d.width }; });
  ok('desktop: legend sits beside the doughnut', dz.side && dz.w >= 200, JSON.stringify(dz));
  ok('desktop: no sideways scroll, no errors', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && errors.length === 0, errors.join(' | '));
  await ctx.close(); await browser.close(); server.close();
  const f = results.filter((r) => !r).length; console.log(`money_expenses_ui: ${results.length - f} passed, ${f} failed`); process.exit(f ? 1 : 0);
})();
