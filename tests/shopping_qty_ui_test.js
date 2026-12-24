/* 0.74.0 Shopping: "How many?" on each item, and the list keeping your place when it redraws (Luke, 16 Dec: after
   adding an item and scrolling down, the Household › Shopping page jumped back to the top). Fixed date Wed 16 Dec 10:36.
   Run: node tests/shopping_qty_ui_test.js   (SHOTS=/dir saves screenshots) */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  -> ' + String(d).slice(0, 400)}`); };
const SHOTS = process.env.SHOTS || '';

async function boot(browser, vp, theme = 'dark') {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript((theme) => { const Base = window.Date, off = new Base('2026-12-16T10:36:00').getTime() - Base.now();
    class D extends Base { constructor(...a) { if (a.length) super(...a); else super(Base.now() + off); } static now() { return Base.now() + off; } } D.__orvaneFrozen = true; window.Date = D;
    try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false, at: '2026-12-01T00:00:00Z', v: 1 })); localStorage.setItem('daymate:theme', theme); } catch (_) {} }, theme);
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'warning' && /hook failed/.test(m.text())) errors.push(m.text()); });
  await page.goto(`http://localhost:${server.address().port}/`); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ name: 'Luke', onboarded: true }); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); setInterval(() => { const a = document.getElementById('app'); if (a) a.inert = false; }, 50);
    DAYMATE.Account.set({ user: { id: 'u1', email: 'a@b.c' }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false } });
    const S = DAYMATE.Store;
    ['Milk','Butter','Fairy liquid','Chilli beans','Jacket potatoes frozen'].forEach((n) => S.add('shopping', { name: n, quantity: '', category: 'other', checked: false }));
    for (let i = 0; i < 26; i++) S.add('shopping', { name: `Ticked thing ${i + 1}`, quantity: '', category: 'other', checked: true });
  });
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}
const go = async (page, h) => { await page.evaluate((h) => { location.hash = '#/x'; location.hash = h; }, h); await page.waitForTimeout(500); };
const y = (page) => page.evaluate(() => Math.round(window.scrollY || (document.scrollingElement || document.documentElement).scrollTop));

(async () => {
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch();
  for (const theme of ['light', 'dark']) {
    const { ctx, page, errors } = await boot(browser, { width: 390, height: 844 }, theme);
    await go(page, '#/household/shopping');
    ok(`${theme}: Shopping tab shows the list on the page`, await page.isVisible('#view-household #shoppingList'));
    // 1. the bug (Luke, 16 Dec): add an item, scroll down, then the page redraws (sync) → it jumped to the top
    await page.fill('#shoppingInput', 'Bread'); await page.press('#shoppingInput', 'Enter'); await page.waitForTimeout(300);
    await page.evaluate(() => window.scrollTo(0, 900)); await page.waitForTimeout(200);
    const before = await y(page);
    await page.evaluate(() => DAYMATE.views.renderAll()); await page.waitForTimeout(250);
    const after = await y(page);
    ok(`${theme}: a redraw after adding keeps your place in the list (was ${before}, now ${after})`, before > 300 && Math.abs(after - before) <= 2, `${before} → ${after}`);
    // a synced change from the partner (Store change → redraw) also keeps your place
    await page.evaluate(() => DAYMATE.Store.add('shopping', { name: 'Eggs', quantity: '', category: 'other', checked: false })); await page.waitForTimeout(300);
    const after2 = await y(page);
    ok(`${theme}: a new item arriving doesn't throw you to the top`, Math.abs(after2 - before) <= 80, `${before} → ${after2}`);
    // ticking an item low on the page
    // 0.99.4: put the item on screen first (with the Past receipts link it sat just below the screen, so the click itself scrolled)
    await page.evaluate(() => { window.scrollTo(0, 900); const el = document.querySelectorAll('#view-household #shoppingList .shop__item.is-checked [data-action="toggle-shop"]')[5]; if (el && el.getBoundingClientRect().bottom > innerHeight - 20) window.scrollBy(0, el.getBoundingClientRect().bottom - innerHeight + 120); }); await page.waitForTimeout(150); const b3 = await y(page);
    await page.click('#view-household #shoppingList .shop__item.is-checked [data-action="toggle-shop"] >> nth=5'); await page.waitForTimeout(300);
    ok(`${theme}: unticking an item down the list keeps your place`, Math.abs((await y(page)) - b3) <= 80, `${b3} → ${await y(page)}`);

    // 2. How many? (0.74.0)
    await page.evaluate(() => window.scrollTo(0, 0));
    const milk = '#view-household #shoppingList .shop__item:has(.shop__name:text-is("Milk"))';
    await page.click(`${milk} .shop__main`); await page.waitForTimeout(250);
    ok(`${theme}: tapping an item asks How many?`, await page.isVisible(`${milk} .shop__qtybox`) && /How many\?/.test(await page.textContent(`${milk} .shop__qtybox`)));
    ok(`${theme}: starts at 1 with − disabled`, (await page.textContent(`${milk} .shop__count`)).trim() === '1' && await page.isDisabled(`${milk} [data-d="-1"]`));
    await page.click(`${milk} [data-d="1"]`); await page.waitForTimeout(150); await page.click(`${milk} [data-d="1"]`); await page.waitForTimeout(150);
    const q = () => page.evaluate(() => DAYMATE.Store.state.shopping.find((i) => i.name === 'Milk').quantity);
    ok(`${theme}: + twice → 3, saved straight away`, (await q()) === '3' && (await page.textContent(`${milk} .shop__count`)).trim() === '3', await q());
    ok(`${theme}: the number shows next to the item as ×3`, (await page.textContent(`${milk} .shop__qty`)).trim() === '×3');
    await page.click(`${milk} [data-d="-1"]`); await page.waitForTimeout(150);
    ok(`${theme}: − takes one off (2)`, (await q()) === '2');
    await page.click(`${milk} .shop__qtydone`); await page.waitForTimeout(200);
    ok(`${theme}: Done closes it, ×2 stays next to Milk`, !(await page.isVisible(`${milk} .shop__qtybox`)) && (await page.textContent(`${milk} .shop__qty`)).trim() === '×2');
    // down to 1 clears the number
    await page.click(`${milk} .shop__main`); await page.waitForTimeout(200); await page.click(`${milk} [data-d="-1"]`); await page.waitForTimeout(150);
    ok(`${theme}: back to 1 → no number shown`, (await q()) === '' && !(await page.$(`${milk} .shop__qty`)));
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    ok(`${theme}: Escape closes How many?`, !(await page.isVisible(`${milk} .shop__qtybox`)));
    // the full edit is still there
    await page.click(`${milk} .shop__main`); await page.waitForTimeout(200); await page.click(`${milk} .shop__qtyedit`); await page.waitForTimeout(200);
    ok(`${theme}: "Change name, amount or aisle" opens the full edit`, await page.isVisible('#view-household #shoppingList .is-editing [data-f=quantity]'));
    await page.click('#view-household #shoppingList [data-action="cancel-shop-edit"]'); await page.waitForTimeout(200);
    // typed amounts keep their unit
    await page.fill('#shoppingInput', '2 tins of tomatoes'); await page.press('#shoppingInput', 'Enter'); await page.waitForTimeout(300);
    const tom = '#view-household #shoppingList .shop__item:has(.shop__name:text-is("tomatoes"))';
    await page.click(`${tom} .shop__main`); await page.waitForTimeout(200); await page.click(`${tom} [data-d="1"]`); await page.waitForTimeout(150);
    ok(`${theme}: "2 tins" + → "3 tins"`, (await page.evaluate(() => DAYMATE.Store.state.shopping.find((i) => i.name === 'tomatoes').quantity)) === '3 tins');
    const fit = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
    ok(`${theme}: no sideways scroll`, fit);
    const boxes = await Promise.all((await page.locator(`${tom} .shop__step`).all()).map((l) => l.boundingBox()));
    ok(`${theme}: − and + are at least 44px`, boxes.length === 2 && boxes.every((b) => b && b.height >= 44 && b.width >= 44), JSON.stringify(boxes));
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: path.join(SHOTS, `shop-qty-${theme}.png`) }); }

    // 3. 0.75.0: after the shop, "Paid? Add what it cost" logs one total for the ticked items as Money spending (Premium)
    const paid = '#view-household #shoppingList .shop__paid';
    ok(`${theme}: under In the trolley there's "Paid? Add what it cost"`, await page.isVisible(paid) && /Paid\? Add what it cost/.test(await page.textContent(paid)));
    if (SHOTS) { await page.locator(paid).scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, 150)); await page.screenshot({ path: path.join(SHOTS, `shop-paid-btn-${theme}.png`) }); }
    await page.click(`${paid} [data-action="mn-spend-shop"]`); await page.waitForSelector('#m-spend.is-open');
    if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, `shop-paid-sheet-${theme}.png`) }); }
    const info = await page.textContent('#mnSpInfo');
    ok(`${theme}: it opens "What did you pay?" listing what's in the trolley`, /What did you pay\?/.test(await page.textContent('#mnSpTitle')) && /\d+ items in your trolley: .*Ticked thing/.test(info), info.slice(0, 120));
    ok(`${theme}: filled in: Food & drink, "Shopping", today`, (await page.inputValue('#mnSpCat')) === 'food' && (await page.inputValue('#mnSpNote')) === 'Shopping' && (await page.inputValue('#mnSpDate')) === '2026-12-16');
    ok(`${theme}: the button says Save`, (await page.textContent('#mnSpSave')).trim() === 'Save');
    await page.fill('#mnSpAmount', '45.20'); await page.click('#mnSpSave'); await page.waitForTimeout(400);
    const sp = await page.evaluate(() => DAYMATE.Store.state.household.filter((h) => h.kind === 'spend'));
    ok(`${theme}: saved once as spending: £45.20, Food & drink, today`, sp.length === 1 && sp[0].pence === 4520 && sp[0].cat === 'food' && sp[0].date === '2026-12-16' && sp[0].title === 'Shopping', JSON.stringify(sp));
    ok(`${theme}: the button now says it's paid, so it isn't logged twice by mistake`, /Paid £45\.20 · add another/.test(await page.textContent(paid)) && /Saved in Money/.test(await page.textContent(paid)), await page.textContent(paid));
    ok(`${theme}: the ticked items stay on the list (Clear ticked is still your choice)`, await page.evaluate(() => DAYMATE.Store.state.shopping.filter((i) => i.checked).length > 0));
    await page.click('#view-household #shoppingList .shop__item:not(.is-checked) [data-action="toggle-shop"] >> nth=0'); await page.waitForTimeout(300);
    ok(`${theme}: tick something else → a new trolley, the button asks again`, /Paid\? Add what it cost/.test(await page.textContent(paid)));
    await go(page, '#/money');
        await go(page, '#/household/shopping');
    ok(`${theme}: no page errors`, !errors.length, errors.join(' | '));
    await ctx.close();
  }
  { // free: the button shows a star and opens Premium (spending is Premium for now)
    const { ctx, page, errors } = await boot(browser, { width: 390, height: 844 }, 'light');
    await page.evaluate(() => DAYMATE.Account.set({ user: { id: 'u1', email: 'a@b.c' }, entitlement: { plan: 'free', status: 'none', currentPeriodEnd: null, source: '', willRenew: false } }));
    await go(page, '#/household/shopping');
    const paid = '#view-household #shoppingList .shop__paid';
    ok('free: "Paid?" has no Premium star (0.96.0: logging spending is free)', !/★/.test(await page.textContent(paid)));   // 0.96.0 (spec change)
    await page.click(`${paid} [data-action="mn-spend-shop"]`); await page.waitForTimeout(500);
    ok('free: it opens "What did you pay?", not the Premium sheet', !(await page.isVisible('#m-premium')) && /What did you pay/.test(await page.textContent('#mnSpTitle')) && await page.isVisible('#mnSpTitle'));   // 0.96.0 (spec change)
    ok('free: no page errors', !errors.length, errors.join(' | '));
    await ctx.close();
  }
  await browser.close(); server.close();
  const p = results.filter(Boolean).length; console.log(`\n${p}/${results.length} passed`); process.exit(p === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
