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
    await page.evaluate(() => window.scrollTo(0, 900)); await page.waitForTimeout(150); const b3 = await y(page);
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
    ok(`${theme}: no page errors`, !errors.length, errors.join(' | '));
    await ctx.close();
  }
  await browser.close(); server.close();
  const p = results.filter(Boolean).length; console.log(`\n${p}/${results.length} passed`); process.exit(p === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
