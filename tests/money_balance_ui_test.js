/* 0.72.0 Money: the bank balance you type, on the real app (fixed date Fri 18 Dec 2026, 10:00). Same household as
   money_received_ui_test: worked out You have now £1,022.90; Luke's bank actually says £900.
   Run: node tests/money_balance_ui_test.js   (SHOTS=/dir saves screenshots) */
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
  const browser = await chromium.launch();
  { const { ctx, page, errors } = await boot(browser, { width: 390, height: 844 });
    await go(page, '#/money');
    let have = await txt(page, '#view-money .mn-hero--have');
    ok('no balance yet: worked out (£1,022.90), says what it can’t see, offers "Add bank balance"', /You have now ?£1,022\.90/.test(have) && /can’t see money already in your bank/.test(have) && /Add bank balance/.test(have), have);
    await page.click('#view-money [data-action="mn-bal-open"]'); await page.waitForSelector('#m-balance.is-open');
    const sheet = await txt(page, '#m-balance');
    ok('the sheet asks what’s in the bank, says it’s private, and lists pay due today to tick', /What’s in your bank\?/.test(sheet) && /partner never sees it/.test(sheet) && /Carer’s allowance/.test(sheet) && /Pay due by today, not confirmed/.test(sheet) && !(await page.isVisible('#mnBalRemove')), sheet);
    await page.fill('#mnBalAmount', 'abc'); await page.click('#mnBalForm button[type=submit]'); await page.waitForTimeout(150);
    ok('a bad amount is refused', /Type the balance/.test(await txt(page, '#mnBalError')) && await page.isVisible('#m-balance'));
    await page.fill('#mnBalAmount', '900'); await page.check('#mnBalCheck input[data-bal="pay"]'); await page.click('#mnBalForm button[type=submit]'); await page.waitForTimeout(450);
    have = await txt(page, '#view-money .mn-hero--have');
    ok('saved £900 (with Carer’s ticked as arrived): You have now £900.00, not £1,109.35', /You have now ?£900\.00/.test(have) && /Your bank balance from today, 10:0\d/.test(have), have);
    ok('"How it’s worked out" starts from the balance', /Bank balance, today, 10:0\d ?£900\.00 ?Pay that arrived since ?\+£0\.00 ?Bills paid since ?-£0\.00 ?Spending logged since ?-£0\.00 ?You have now ?£900\.00 ?Bills still to pay by 31 Dec ?-£100\.00/.test(have), have);
    const c = await ca(page);
    ok('the ticked pay is confirmed (so it isn’t asked about or added again)', c.got && c.got['2026-12-18'] && c.got['2026-12-18'].p === 8645 && !c.got['2026-12-18'].t && !(await page.$('#view-money .mn-ask')), JSON.stringify(c.got));
    const rec = await page.evaluate(() => DAYMATE.Store.state.household.filter((h) => h.kind === 'balance'));
    ok('one private balance record', rec.length === 1 && rec[0].pence === 90000 && rec[0].day === '2026-12-18', JSON.stringify(rec));
    // spending after it comes off
    await page.evaluate(() => { DAYMATE.Store.add('household', { kind: 'spend', title: 'Tesco', text: '', cat: 'food', pence: 2000, date: '2026-12-18' }); });
    await page.waitForTimeout(400);
    have = await txt(page, '#view-money .mn-hero--have');
    ok('spending logged after the balance comes off: £880.00', /You have now ?£880\.00/.test(have), have);
    // ticking the energy bill early comes off
    await page.evaluate(() => { const b = DAYMATE.Store.state.reminders.find((r) => r.title === 'Energy'); DAYMATE.Store.update('reminders', b.id, { done: true }); });
    await page.waitForTimeout(400);
    ok('a bill paid after the balance comes off: £780.00', /You have now ?£780\.00/.test(await txt(page, '#view-money .mn-hero--have')), await txt(page, '#view-money .mn-hero--have'));
    // Today card follows
    await go(page, '#/');
    ok('Today card shows the same figure', /You have £780\.00 now/.test(await txt(page, '.td-list')), (await txt(page, '.td-list')).slice(0, 300));
    await go(page, '#/money');
    // overdrawn update
    await page.click('#view-money [data-action="mn-bal-open"]'); await page.waitForSelector('#m-balance.is-open');
    ok('updating: today’s balance is filled in and "Stop using" shows', (await page.inputValue('#mnBalAmount')) === '900.00' && await page.isVisible('#mnBalRemove'), await page.inputValue('#mnBalAmount'));
    await page.fill('#mnBalAmount', '45.50'); await page.check('#mnBalOver'); await page.click('#mnBalForm button[type=submit]'); await page.waitForTimeout(450);
    have = await txt(page, '#view-money .mn-hero--have');
    ok('overdrawn: You have now -£45.50, still one record', /You have now ?-£45\.50/.test(have) && (await page.evaluate(() => DAYMATE.Store.state.household.filter((h) => h.kind === 'balance').length)) === 1, have);
    // stale nudge
    await page.evaluate(() => { const b = DAYMATE.Store.state.household.find((h) => h.kind === 'balance'); DAYMATE.Store.update('household', b.id, { day: '2026-12-10', at: '2026-12-10T09:00:00.000Z' }); });
    await go(page, '#/money');
    ok('after a week it nudges to update', /Updated 8 days ago/.test(await txt(page, '#view-money .mn-hero--have')), await txt(page, '#view-money .mn-hero--have'));
    await shot(page, 'balance-dark-390');
    // remove
    await page.click('#view-money [data-action="mn-bal-open"]'); await page.waitForSelector('#m-balance.is-open'); await page.click('#mnBalRemove'); await page.waitForTimeout(450);
    have = await txt(page, '#view-money .mn-hero--have');
    ok('stop using it: back to worked out (1,672.90 + 86.45 − 600 − 100 − 70 = £989.35)', /You have now ?£989\.35/.test(have) && /Add bank balance/.test(have) && !(await page.evaluate(() => DAYMATE.Store.state.household.some((h) => h.kind === 'balance'))), have);
    ok('no page errors', !errors.length, errors.join(' | '));
    await ctx.close();
  }
  for (const [vp, theme] of [[{ width: 320, height: 700 }, 'light'], [{ width: 1280, height: 900 }, 'dark']]) {
    const { ctx, page, errors } = await boot(browser, vp, theme);
    await go(page, '#/money');
    await page.click('#view-money [data-action="mn-bal-open"]'); await page.waitForSelector('#m-balance.is-open');
    await page.fill('#mnBalAmount', '1234.56'); await page.click('#mnBalForm button[type=submit]'); await page.waitForTimeout(450);
    const fit = await page.evaluate(() => ({ sx: document.documentElement.scrollWidth <= innerWidth + 1, row: [...document.querySelectorAll('.mn-bal__row')].every((t) => t.scrollWidth <= t.clientWidth + 1) }));
    ok(`${theme} ${vp.width}px: no sideways scroll with a balance`, fit.sx && fit.row, JSON.stringify(fit));
    ok(`${theme} ${vp.width}px: no page errors`, !errors.length, errors.join(' | '));
    await shot(page, `balance-${theme}-${vp.width}`);
    await ctx.close();
  }
  await browser.close(); server.close();
  const p = results.filter(Boolean).length; console.log(`\n${p}/${results.length} passed`); process.exit(p === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
