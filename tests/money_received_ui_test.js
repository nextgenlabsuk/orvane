/* 0.69.0 Money (0.73.0 names: Coming in, By payday, by then): the money you actually have vs expected pay, on the real app (fixed date Fri 18 Dec 2026, 10:00).
   Household: Wages £1,500 on the 1st (monthly); Carer's allowance £86.45 every Friday (4, 11, 18, 25 Dec); rent £600 paid
   on the 3rd; energy £100 due on the 20th; £50 of food logged; food budget £300. Premium.
   By hand: You have now = 1,500 + 86.45 × 2 (4 + 11 Dec) − 600 − 50 = £1,022.90. Expected = 18 + 25 Dec = £172.90.
   Projected by payday = 1,022.90 − 100 (energy) + 172.90 = £1,095.80. The 18th's payment is due today: "Did it arrive?".
   Run: node tests/money_received_ui_test.js   (SHOTS=/dir saves screenshots) */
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
    ok('1. expected Carer’s allowance isn’t in money you have: You have now £1,022.90', /You have now ?£1,022\.90/.test(have), have);
    ok('…Expected +£172.90 (next: Carer’s allowance today + 1 more) and Projected by payday £1,095.80, called a forecast', /Coming in ?\+£172\.90/.test(have) && /Carer’s allowance Fri 18 Dec \+ 1 more/.test(have) && /By payday ?£1,095\.80/.test(have) && /forecast/i.test(have), have);
    // 0.73.0 (spec change): Overview is about cash: the budget figure moved to Categories, and the Money in / Left card is gone
    ok('Overview leads with the three cash figures, with no budget figure or repeated Left card', await page.evaluate(() => !!document.querySelector('#view-money .mn-hero--have') && !document.querySelector('#view-money .mn-page[data-tab="overview"] .mn-hero--spare') && !document.querySelector('#view-money .mn-ov')));
    ok('"How it’s worked out" adds up: 1,672.90 in − 600 − 50 = 1,022.90; − 100 + 172.90 = 1,095.80', /Pay that arrived since 1 Dec ?\+£1,672\.90 ?Bills paid ?-£600\.00 ?Spending logged ?-£50\.00 ?You have now ?£1,022\.90 ?Bills still to pay by 31 Dec ?-£100\.00 ?Pay still coming by 31 Dec ?\+£172\.90 ?By payday ?£1,095\.80/.test(have), have);
    const ask = await txt(page, '#view-money .mn-ask');
    ok('on the day it’s due Hivora asks "Did it arrive?"', /Did Carer’s allowance arrive\? ?£86\.45 expected today/.test(ask) && /Yes, it arrived/.test(ask) && /Different amount/.test(ask) && /Not yet/.test(ask), ask);
    const row18 = await txt(page, '#view-money .mn-tl__row--in[data-date="2026-12-18"]'), row20 = await txt(page, '#view-money .mn-tl__row--out[data-date="2026-12-20"]'), row25 = await txt(page, '#view-money .mn-tl__row--in[data-date="2026-12-25"]');
    ok('2 + 3. timeline: the 18th is "Expected" and the projection goes up by £86.45 on it (£1,109.35 projected)', /Expected/.test(row18) && /£1,109\.35 by then/.test(row18), row18);
    ok('8. energy comes off on the 20th (£1,009.35 projected), the 25th adds £86.45 (£1,095.80 projected)', /£1,009\.35 by then/.test(row20) && /Expected/.test(row25) && /£1,095\.80 by then/.test(row25), `${row20} | ${row25}`);
    ok('timeline head calls it a projected balance', /Your balance after each one/.test(await txt(page, '#view-money .mn-tl__head')));
    await shot(page, 'received-before-dark-390');

    // 4. confirm: exactly once
    await page.click('#view-money .mn-ask [data-action="mn-pay-got"]'); await page.waitForTimeout(400);
    have = await txt(page, '#view-money .mn-hero--have');
    ok('4. "Yes, it arrived": You have now goes up by £86.45 (£1,109.35); expected £86.45; projection unchanged', /You have now ?£1,109\.35/.test(have) && /Coming in ?\+£86\.45/.test(have) && /By payday ?£1,095\.80/.test(have), have);
    let c = await ca(page);
    ok('…recorded once on the pay (got[2026-12-18] = £86.45) and the question goes away', c.got && Object.keys(c.got).length === 1 && c.got['2026-12-18'].p === 8645 && !(await page.$('#view-money .mn-ask')), JSON.stringify(c.got));
    ok('…the timeline says Received, the balance there is now real', /Received/.test(await txt(page, '#view-money .mn-tl__row--in[data-date="2026-12-18"]')) && /£1,109\.35 now/.test(await txt(page, '#view-money .mn-tl__row--in[data-date="2026-12-18"]')), await txt(page, '#view-money .mn-tl__row--in[data-date="2026-12-18"]'));
    await page.click('.toast__btn'); await page.waitForTimeout(400);
    ok('Undo from the toast puts it back to expected (£1,022.90)', /You have now ?£1,022\.90/.test(await txt(page, '#view-money .mn-hero--have')) && !!(await page.$('#view-money .mn-ask')));

    // different amount, from the question
    await page.click('#view-money .mn-ask [data-action="mn-pay-open"]'); await page.waitForSelector('#m-payin.is-open');
    ok('"Different amount" opens the payment sheet, filled in with £86.45 and today', (await page.inputValue('#mnPiAmount')) === '86.45' && (await page.inputValue('#mnPiDate')) === '2026-12-18' && /£86\.45 expected today/.test(await txt(page, '#mnPiInfo')));
    await page.fill('#mnPiDate', '2026-12-25'); await page.click('#mnPiForm button[type=submit]'); await page.waitForTimeout(200);
    ok('can’t say it arrived on a day still to come', /today or earlier/.test(await txt(page, '#mnPiError')) && await page.isVisible('#m-payin'));
    await page.fill('#mnPiDate', '2026-12-18'); await page.fill('#mnPiAmount', '80'); await page.click('#mnPiForm button[type=submit]'); await page.waitForTimeout(450);
    have = await txt(page, '#view-money .mn-hero--have');
    ok('£80 arrived instead: You have now £1,102.90, projection £1,089.35', /You have now ?£1,102\.90/.test(have) && /By payday ?£1,089\.35/.test(have), have);
    ok('…timeline says what came in and what was expected', /Received \(expected £86\.45\)/.test(await txt(page, '#view-money .mn-tl__row--in[data-date="2026-12-18"]')) && /\+£80\.00/.test(await txt(page, '#view-money .mn-tl__row--in[data-date="2026-12-18"]')));

    // back to expected, then "Not yet"
    await page.click('#view-money .mn-tl__row--in[data-date="2026-12-18"] [data-action="mn-pay-open"]'); await page.waitForSelector('#m-payin.is-open');
    ok('tapping the payment in the timeline opens it, with "Back to expected"', await page.isVisible('#mnPiUndo') && /Arrived 18 Dec: £80\.00/.test(await txt(page, '#mnPiState')));
    await page.click('#mnPiUndo'); await page.waitForTimeout(450);
    ok('5. back to expected: money you have is back to £1,022.90', /You have now ?£1,022\.90/.test(await txt(page, '#view-money .mn-hero--have')) && !(await ca(page)).got['2026-12-18']);
    await page.click('#view-money .mn-ask [data-action="mn-pay-later"]'); await page.waitForTimeout(400);
    ok('"Not yet" hides the question until tomorrow; nothing changes in the figures', !(await page.$('#view-money .mn-ask')) && /You have now ?£1,022\.90/.test(await txt(page, '#view-money .mn-hero--have')));

    // didn't come
    await page.click('#view-money .mn-tl__row--in[data-date="2026-12-18"] [data-action="mn-pay-open"]'); await page.waitForSelector('#m-payin.is-open');
    await page.click('#mnPiMissed'); await page.waitForTimeout(450);
    have = await txt(page, '#view-money .mn-hero--have');
    ok('"It didn’t come": out of expected (+£86.45 left: the 25th) and the projection (£1,009.35), money you have unchanged', /You have now ?£1,022\.90/.test(have) && /Coming in ?\+£86\.45/.test(have) && /By payday ?£1,009\.35/.test(have), have);
    ok('…the timeline shows it struck through as "Didn’t come"', /Didn’t come/.test(await txt(page, '#view-money .mn-tl__row--in[data-date="2026-12-18"]')) && !!(await page.$('#view-money .mn-tl__row--in[data-date="2026-12-18"] s')));

    // income tab
    await page.click('[data-action="mn-tab"][data-tab="income"]'); await page.waitForTimeout(350);
    const inc = await txt(page, '#view-money .mn-sec--landing');
    ok('Income › Landing in: each payment says Received / Expected / Didn’t come', /Received · Tue 1 Dec/.test(inc) && /Received · Fri 4 Dec/.test(inc) && /Didn’t come · Fri 18 Dec/.test(inc) && /Expected · Fri 25 Dec/.test(inc), inc);
    ok('Income summary: arrived vs expected', /£1,672\.90 in, £86\.45 expected/.test(await txt(page, '#view-money .mn-sum')), await txt(page, '#view-money .mn-sum'));

    // 6. edit the pay: this month follows, expected recalculates
    await page.click('.mn-row:has-text("Carer") [data-action="mn-income-edit"]'); await page.waitForSelector('#m-income.is-open');
    await page.fill('#mnIcAmount', '90'); await page.click('#mnIcForm button[type=submit]'); await page.waitForTimeout(450);
    await page.click('[data-action="mn-tab"][data-tab="overview"]'); await page.waitForTimeout(350);
    have = await txt(page, '#view-money .mn-hero--have');
    ok('6. editing the pay to £90: expected +£90.00, this month’s payments follow (1,500 + 180 − 650 = £1,030.00), projection £1,020.00', /Coming in ?\+£90\.00/.test(have) && /You have now ?£1,030\.00/.test(have) && /By payday ?£1,020\.00/.test(have), have);
    c = await ca(page);
    ok('…the "didn’t come" answer for the 18th survives the edit', c.got && c.got['2026-12-18'] && c.got['2026-12-18'].p === 0, JSON.stringify(c.got));

    // Today card
    await go(page, '#/');
    const today = await txt(page, '.td-list');
    ok('Today card leads with money you have now + the projection by payday', /You have £1,030\.00 now · £1,020\.00 by payday/.test(today), today.slice(0, 300));

    // 7. delete the pay
    await go(page, '#/money'); await page.click('[data-action="mn-tab"][data-tab="income"]'); await page.waitForTimeout(300);
    await page.click('.mn-row:has-text("Carer") [data-action="mn-income-edit"]'); await page.waitForSelector('#m-income.is-open'); await page.click('#mnIcDelete'); await page.waitForTimeout(400);
    await page.click('[data-action="mn-tab"][data-tab="overview"]'); await page.waitForTimeout(350);
    have = await txt(page, '#view-money .mn-hero--have');
    ok('7. deleting the pay removes it from expected and the forecast (Expected +£0.00, projection £750.00)', /Coming in ?\+£0\.00/.test(have) && /You have now ?£850\.00/.test(have) && /By payday ?£750\.00/.test(have) && !(await page.$('#view-money .mn-tl__row--in[data-date="2026-12-25"]')), have);
    ok('no page errors', !errors.length, errors.join(' | '));
    await ctx.close();
  }
  // light theme, small phone and desktop: no sideways scroll, the three figures fit
  for (const [vp, theme] of [[{ width: 320, height: 700 }, 'light'], [{ width: 1280, height: 900 }, 'light'], [{ width: 390, height: 844 }, 'light']]) {
    const { ctx, page, errors } = await boot(browser, vp, theme);
    await go(page, '#/money');
    const fit = await page.evaluate(() => ({ sx: document.documentElement.scrollWidth <= innerWidth + 1, tiles: [...document.querySelectorAll('.mn-have__tile')].every((t) => t.scrollWidth <= t.clientWidth + 1) }));
    ok(`${theme} ${vp.width}px: no sideways scroll, the Expected / Projected tiles fit`, fit.sx && fit.tiles, JSON.stringify(fit));
    ok(`${theme} ${vp.width}px: no page errors`, !errors.length, errors.join(' | '));
    await shot(page, `received-${theme}-${vp.width}`);
    await ctx.close();
  }
  await browser.close(); server.close();
  const p = results.filter(Boolean).length; console.log(`\n${p}/${results.length} passed`); process.exit(p === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
