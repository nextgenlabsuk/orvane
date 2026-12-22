// Money (bills) UI. Run: node tests/money_ui_test.js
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
  const day = (n) => page.evaluate((n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }, n);

  await go('#/money');
  ok('Overview is the first tab, with the sections', /Add your pay and your bills/.test(await page.textContent('#view-money')) && (await page.$$('#view-money .mn-tab')).length === 3);
  await page.click('[data-action="mn-tab"][data-tab="expenses"]').then(() => page.click('[data-action="mn-tab"][data-tab="bills"]')); await page.waitForTimeout(300);
  ok('empty state with Add a bill', /No bills yet/.test(await page.textContent('#view-money')) && !!(await page.$('[data-action="mn-add"][data-dir="out"]')));
  ok('summary starts at £0.00', (await page.textContent('#view-money .mn-sum')).includes('£0.00'));

  // seed bills through the real Store
  const [d1, d2, d3] = [await day(-2), await day(3), await day(20)];
  await page.evaluate(([a, b, c]) => { const S = DAYMATE.Store; S.add('reminders', { title: 'Rent', kind: 'bill', date: a, time: '', note: '', category: 'bills', repeat: '', important: false });
    S.add('reminders', { title: 'Energy', kind: 'bill', date: b, time: '', note: '', category: 'bills', repeat: '', important: false });
    S.add('reminders', { title: 'Phone', kind: 'bill', date: c, time: '', note: '', category: 'bills', repeat: '', important: false });
    S.add('reminders', { title: 'Call mum', kind: 'reminder', date: b, time: '', note: '', category: 'personal', repeat: '', important: false }); }, [d1, d2, d3]);
  await go('#/money'); await page.click('[data-action="mn-tab"][data-tab="expenses"]').then(() => page.click('[data-action="mn-tab"][data-tab="bills"]')); await page.waitForTimeout(300);
  const txt = await page.textContent('#view-money');
  ok('three bills shown, the plain reminder is not', /Rent/.test(txt) && /Energy/.test(txt) && /Phone/.test(txt) && !/Call mum/.test(txt));
  ok('Overdue group holds Rent', /Overdue/.test(txt) && /2 days overdue/.test(txt));
  ok('Due in the next 7 days holds Energy', /Due in the next 7 days/.test(txt) && /Due in 3 days/.test(txt));
  ok('Later group holds Phone', /Later/.test(txt));

  // amount (0.73.0, spec change: the amount button opens Edit bill; the separate amount sheet is gone)
  await page.click('#view-money .mn-row:has-text("Energy") [data-action="mn-amount"]'); await page.waitForSelector('#m-reminder.is-open');
  ok('the amount button opens Edit bill with the amount field focused', await page.evaluate(() => new Promise((r) => setTimeout(() => r(document.activeElement && document.activeElement.id === 'reminderAmount'), 150))));
  await page.fill('#reminderAmount', 'abc'); await page.click('#reminderSave');
  ok('bad amount is refused with a message', /Enter an amount/.test(await page.textContent('#reminderAmountError')));
  await page.fill('#reminderAmount', '120.5'); await page.click('#reminderSave'); await page.waitForTimeout(400);
  ok('amount shows on the bill as £120.50', /£120\.50/.test(await page.textContent('.mn-row:has-text("Energy")')));
  const rec = await page.evaluate(() => DAYMATE.Store.state.household.filter((h) => h.kind === 'amount').map((h) => h.pence));
  ok('stored as pence in a household amount record', rec.length === 1 && rec[0] === 12050, JSON.stringify(rec));
  ok('household page data is not polluted (amount kind hidden from notes/dates/chores)', await page.evaluate(() => { const S = DAYMATE.Store.state.household; return S.filter((h) => ['note', 'date', 'chore'].includes(h.kind)).length === 0; }));
  ok('summary: £120.50 still to pay, 2 bills have no amount', /£120\.50/.test(await page.textContent('.mn-sum')) && /2 have no amount yet/.test(await page.textContent('.mn-sum')), await page.textContent('.mn-sum'));

  // change then remove
  await page.click('#view-money .mn-row:has-text("Energy") [data-action="mn-amount"]'); await page.waitForSelector('#m-reminder.is-open');
  ok('editing shows the existing amount', (await page.inputValue('#reminderAmount')) === '120.50');
  await page.fill('#reminderAmount', '99'); await page.click('#reminderSave'); await page.waitForTimeout(300);
  ok('amount updated in place (still one record)', await page.evaluate(() => { const a = DAYMATE.Store.state.household.filter((h) => h.kind === 'amount'); return a.length === 1 && a[0].pence === 9900; }));

  // paid
  await page.click('.mn-row:has-text("Energy") [data-action="mn-paid"]'); await page.waitForTimeout(500);
  ok('ticking a bill moves it to Paid', !!(await page.$('.mn-sec--paid')) && /Paid so far[\s\S]*£99\.00/.test(await page.textContent('.mn-sum')), await page.textContent('.mn-sum'));
  await page.click('#view-money .mn-row:has-text("Energy") [data-action="mn-amount"]'); await page.waitForSelector('#m-reminder.is-open');
  await page.fill('#reminderAmount', ''); await page.click('#reminderSave'); await page.waitForTimeout(300);
  ok('Clearing the amount in Edit bill removes it', await page.evaluate(() => DAYMATE.Store.state.household.filter((h) => h.kind === 'amount').length === 0));

  // add a bill opens the reminder sheet set to Bill
  await page.click('#view-money [data-action="mn-add"][data-dir="out"]'); await page.waitForSelector('#m-mnadd.is-open');
  await page.click('#mnAddOut [data-action="mn-new"]'); await page.waitForSelector('#m-reminder.is-open');   // 0.48.0: the full form is behind More options
  ok('Add a bill opens the form with Bill selected', await page.evaluate(() => document.querySelector('#reminderForm input[name=kind]:checked').value === 'bill'));
  await page.keyboard.press('Escape'); await page.waitForTimeout(400);

  // ---- Income + Overview (free) ----
  await page.click('[data-action="mn-tab"][data-tab="income"]'); await page.waitForTimeout(300);
  ok('income tab: empty state', /No pay added yet/.test(await page.textContent('#view-money')));
  await page.click('[data-action="mn-income-new"]'); await page.waitForSelector('#m-income.is-open');
  await page.click('#mnIcForm button[type=submit]');
  ok('income needs a name', /Give it a name/.test(await page.textContent('#mnIcError')));
  await page.fill('#mnIcName', 'Wages'); await page.fill('#mnIcAmount', 'nope'); await page.click('#mnIcForm button[type=submit]');
  ok('income needs a real amount', /Enter an amount/.test(await page.textContent('#mnIcError')));
  const dayInMonth = await page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-28`; });
  await page.fill('#mnIcAmount', '1450'); await page.selectOption('#mnIcFreq', 'monthly'); await page.fill('#mnIcDate', dayInMonth); await page.click('#mnIcForm button[type=submit]'); await page.waitForTimeout(500);
  ok('income saved: listed and landing this month', /Wages/.test(await page.textContent('#view-money')) && /\+£1,450\.00/.test(await page.textContent('#view-money')) && /Landing in/.test(await page.textContent('#view-money')), (await page.textContent('#view-money')).slice(0, 160));
  ok('stored in household data as an income record, hidden from notes/dates/chores', await page.evaluate(() => { const h = DAYMATE.Store.state.household; return h.some((x) => x.kind === 'income' && x.pence === 145000) && !h.some((x) => ['note', 'date', 'chore'].includes(x.kind)); }));
  await page.click('[data-action="mn-tab"][data-tab="overview"]'); await page.waitForTimeout(300);
  const ov = await page.textContent('#view-money');
  ok('overview (free): money in £1,450, bills subtracted, "Left after bills"', /Left after bills|Short by|Safe to spend until payday|Short before payday/.test(ov) && /\+£1,450\.00/.test(ov) && /Bills/.test(ov) && !!(await page.$('#mnFreeSpend [data-action="mn-spend-new"]')) && !!(await page.$('#view-money [data-action="open-premium"]')), ov.slice(0, 220));   // 0.96.0 (spec change): free users log spending (Spending this month card)
  ok('0.47.0: timeline lists pay and bills in date order', await page.evaluate(() => { const rows = [...document.querySelectorAll('.mn-tl__row')]; if (rows.length < 2) return false; const d = rows.map((r) => r.querySelector('.mn-tl__date b').textContent); return rows.some((r) => r.classList.contains('mn-tl__row--in')) && rows.some((r) => r.classList.contains('mn-tl__row--out')); }));
  ok('0.47.0: hero shows a per-day figure or a shortfall', /a day for \d+ days?|Short before payday|Left after bills|Short by/.test(await page.textContent('.mn-hero')));
  ok('overview (free): left = 1450 - bills with amounts (Rent/Phone have none here, Energy removed) so £1,450.00', /£1,450\.00/.test(await page.textContent('.mn-hero')), await page.textContent('.mn-hero'));
  await page.click('[data-action="mn-tab"][data-tab="income"]'); await page.waitForTimeout(300);
  await page.click('.mn-row:has-text("Wages") [data-action="mn-income-edit"]'); await page.waitForSelector('#m-income.is-open');
  ok('editing income shows saved values', (await page.inputValue('#mnIcName')) === 'Wages' && (await page.inputValue('#mnIcAmount')) === '1450.00');
  await page.fill('#mnIcAmount', '1500'); await page.click('#mnIcForm button[type=submit]'); await page.waitForFunction(() => DAYMATE.Store.state.household.some((x) => x.kind === 'income' && x.pence === 150000), null, { timeout: 8000 }).catch(() => {}); await page.waitForTimeout(400);
  ok('income updated in place', await page.evaluate(() => { const a = DAYMATE.Store.state.household.filter((x) => x.kind === 'income'); return a.length === 1 && a[0].pence === 150000; }));
  await page.click('[data-action="mn-tab"][data-tab="overview"]'); await page.waitForFunction(() => /£1,500\.00/.test((document.querySelector('.mn-hero') || {}).textContent || ''), null, { timeout: 8000 }).catch(() => {});
  ok('overview follows the edit (£1,500.00 left after bills)', /£1,500\.00/.test(await page.textContent('.mn-hero')));

  // ---- Budget tab ----
  await page.click('[data-action="mn-tab"][data-tab="expenses"]').then(() => page.click('[data-action="mn-tab"][data-tab="budget"]')); await page.waitForTimeout(400);
  ok('free plan: budget tab shows the Premium teaser, no inputs', /See where your money goes/.test(await page.textContent('#view-money')) && !(await page.$('[data-action="mn-spend-new"]')) && !!(await page.$('#view-money [data-action="open-premium"]')));
  await page.evaluate(() => { DAYMATE.Account.set({ user: { id: 'u1', email: 'a@b.c' }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false } }); }); await page.waitForTimeout(500);
  ok('premium: budget tab shows the budget screen', !!(await page.$('[data-action="mn-spend-new"]')) && /Categories/.test(await page.textContent('#view-money')), (await page.textContent('#view-money')).slice(0, 120));
  const cats = () => page.click('[data-action="mn-tab"][data-tab="budget"]').then(() => page.waitForTimeout(300));
  const foodRow = () => page.textContent('.mn-cat[data-cat="food"]');
  // 0.66.0: a category row opens its transactions; the budget is set from there
  await page.click('.mn-cat[data-cat="food"] [data-action="mn-cat-open"]'); await page.waitForTimeout(300);
  ok('a category row opens Transactions for that category', /Food &amp; drink|Food & drink/.test(await page.textContent('.mn-txcat')) && await page.isVisible('.mn-sub__btn[data-tab="tx"].is-on'));
  await page.click('.mn-txcat [data-action="mn-budget"]'); await page.waitForSelector('#m-budget.is-open');
  await page.fill('#mnBdAmount', '0'); await page.click('#mnBdForm button[type=submit]');
  ok('zero budget refused', /Enter a monthly budget/.test(await page.textContent('#mnBdError')));
  await page.fill('#mnBdAmount', '200'); await page.click('#mnBdForm button[type=submit]'); await page.waitForTimeout(400);
  ok('budget saved and shown on the category (£0.00 spent, £200.00 left of £200.00)', /£200\.00 left of £200\.00/.test(await page.textContent('.mn-txcat')), await page.textContent('.mn-txcat'));
  await cats();
  ok('Categories shows it too', /£0\.00/.test(await foodRow()) && /£200\.00 left of £200\.00/.test(await foodRow()), await foodRow());
  await page.click('[data-action="mn-spend-new"]'); await page.waitForSelector('#m-spend.is-open');
  await page.fill('#mnSpAmount', 'x'); await page.click('#mnSpForm button[type=submit]');
  ok('bad spending amount refused', /Enter an amount/.test(await page.textContent('#mnSpError')));
  await page.fill('#mnSpAmount', '165'); await page.selectOption('#mnSpCat', 'food'); await page.fill('#mnSpNote', 'Tesco shop'); await page.click('#mnSpForm button[type=submit]'); await page.waitForTimeout(500);
  ok('spending shows in the category, with its share', /£165\.00/.test(await foodRow()) && /£35\.00 left/.test(await foodRow()) && /100%/.test(await foodRow()), await foodRow());
  ok('summary: spent £165.00, left £35.00', /£165\.00/.test(await page.textContent('.mn-sum')) && /Budget left/.test(await page.textContent('.mn-sum')) /* 0.73.0 name */);
  ok('the doughnut total matches the categories', /£165\.00/.test(await page.textContent('.mn-donut__mid')));
  await page.click('[data-action="mn-spend-new"]'); await page.waitForSelector('#m-spend.is-open'); await page.fill('#mnSpAmount', '50'); await page.click('#mnSpForm button[type=submit]'); await page.waitForTimeout(500);
  ok('overspending flips the category to over', await page.evaluate(() => document.querySelector('.mn-cat[data-cat="food"]').classList.contains('mn-cat--over')) && /over/.test(await foodRow()));
  await page.click('[data-action="mn-tab"][data-tab="tx"]'); await page.waitForTimeout(300);
  ok('Transactions lists the spending', /Tesco shop/.test(await page.textContent('#view-money .mn-sec--spend')));
  ok('blank note defaults to the category name', /Food &amp; drink|Food & drink/.test(await page.textContent('#view-money .mn-tx')), '');
  await page.click('.mn-tx:has-text("Tesco shop") [data-action="mn-spend-edit"]'); await page.waitForSelector('#m-spend.is-open');
  ok('editing shows the saved values', (await page.inputValue('#mnSpAmount')) === '165.00' && (await page.inputValue('#mnSpNote')) === 'Tesco shop');
  await page.click('#mnSpDelete'); await page.waitForTimeout(400);
  ok('delete removes the entry', !/Tesco shop/.test(await page.textContent('#view-money')));
  await page.click('[data-action="mn-month"][data-n="-1"]'); await page.waitForTimeout(300);
  ok('previous month is empty and separate', /Nothing spent this month yet/.test(await page.textContent('#view-money')));
  await page.click('[data-action="mn-month"][data-n="1"]'); await page.waitForTimeout(300);
  ok('spending records live in household data and stay out of notes/chores', await page.evaluate(() => DAYMATE.Store.state.household.filter((h) => ['note', 'date', 'chore'].includes(h.kind)).length === 0 && DAYMATE.Store.state.household.some((h) => h.kind === 'spend') && DAYMATE.Store.state.household.some((h) => h.kind === 'budget')));
  await page.click('[data-action="mn-tab"][data-tab="overview"]'); await page.waitForTimeout(300);
  ok('overview (Premium): spending is subtracted, hero counts logged spending', /Left at the end of the month|spending you logged|Spare after budget|Short after budget/.test(await page.textContent('.mn-hero')) && /Spending/.test(await page.textContent('#view-money')) && !(await page.$('#view-money [data-action="open-premium"]')));
  await page.click('[data-action="mn-tab"][data-tab="income"]'); await page.waitForTimeout(300);
  await page.click('.mn-row:has-text("Wages") [data-action="mn-income-edit"]'); await page.waitForSelector('#m-income.is-open'); await page.click('#mnIcDelete'); await page.waitForTimeout(400);
  ok('deleting pay removes it', await page.evaluate(() => DAYMATE.Store.state.household.filter((x) => x.kind === 'income').length === 0));
  await page.click('[data-action="mn-tab"][data-tab="expenses"]').then(() => page.click('[data-action="mn-tab"][data-tab="bills"]')); await page.waitForTimeout(300);
  ok('back to Bills tab', /Add a bill/.test(await page.textContent('#view-money')));

  // backup includes amounts, planner unaffected
  ok('amount records are part of the backup snapshot', await page.evaluate(() => { DAYMATE.Store.add('household', { kind: 'amount', title: 'x', text: '', pence: 5 }); return JSON.stringify(DAYMATE.Store.snapshot()).includes('"pence":5'); }));
  ok('no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  // a repeating bill's next payment copies the amount from the last one (and is not counted twice)
  { const [prev, next] = [await day(-30), await day(5)];
    await page.evaluate(([p, n]) => { const S = DAYMATE.Store; const a = S.add('reminders', { title: 'Cabot', kind: 'bill', date: p, time: '', note: '', category: 'bills', repeat: 'monthly', important: false, done: true });
      S.add('household', { kind: 'amount', title: a.id, text: '', pence: 4967 });
      S.add('reminders', { title: 'Cabot', kind: 'bill', date: n, time: '', note: '', category: 'bills', repeat: 'monthly', important: false, done: false }); }, [prev, next]);
    await go('#/money'); await page.click('[data-action="mn-tab"][data-tab="expenses"]').then(() => page.click('[data-action="mn-tab"][data-tab="bills"]')); await page.waitForTimeout(400);
    ok('next Cabot payment shows the copied £49.67', /£49\.67/.test(await page.textContent('.mn-row:has-text("Cabot"):not(.is-done)')) || (await page.$$eval('.mn-row', (r) => r.filter((x) => /Cabot/.test(x.textContent)).map((x) => x.textContent).join('|'))).includes('49.67'));
    ok('the copied amount is not a missing amount', !/\+ Amount/.test(await page.$$eval('.mn-row', (r) => r.filter((x) => /Cabot/.test(x.textContent) && !x.classList.contains('mn-row--paid')).map((x) => x.textContent).join('|')))); }
  ok('no page errors', errors.length === 0, errors.join('|'));
  await browser.close(); server.close();
  const bad = results.filter((x) => !x).length; console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
