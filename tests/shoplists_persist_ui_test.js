/* 0.76.0 Shopping lists: iPhone zoom + lists vanishing after navigation (Luke, 16 Dec brief "SHOPPING LISTS BUG
   INVESTIGATION"). Tests A (no field under 16px at any display/text size, pinch-zoom still allowed), B (navigation
   keeps the list and saved lists), C (saved list items survive close / reopen / navigation / refresh), E (existing
   features). Test D (sync, offline, reconnect) is in shoplists_nav_sync_test.js.
   Run: node tests/shoplists_persist_ui_test.js */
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
    ['Butter', 'Bread'].forEach((n) => S.add('shopping', { name: n, quantity: '', category: 'other', checked: false }));
  });
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}
const go = async (page, h) => { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(450); };
// opening a sheet right after closing one can be missed on a busy machine: wait for the close, try again once
const openList = async (page) => { for (let i = 0; i < 2; i++) { await page.waitForFunction(() => !document.querySelector('#m-shoplist.is-open'), null, { timeout: 5000 }).catch(() => {}); await page.$eval('#view-household #shopSaved [data-action="sl-open"]', (b) => b.click()); try { await page.waitForSelector('#m-shoplist.is-open', { timeout: 8000 }); return; } catch (_) { /* try again */ } } await page.waitForSelector('#m-shoplist.is-open', { timeout: 5000 }); };
const tab = async (page, t) => { await page.$eval(`#view-household .hh-tab[data-tab="${t}"]`, (b) => b.click()); await page.waitForTimeout(400); };
const seen = (page) => page.evaluate(() => {
  const v = document.querySelector('#view-household'), on = (el) => !!el && el.offsetParent !== null;
  return { panel: on(v.querySelector('#shopPanel')), lists: [...v.querySelectorAll('#shopSaved .slcard')].filter(on).map((c) => `${c.querySelector('strong').textContent}:${c.querySelector('small').textContent}`),
    items: [...v.querySelectorAll('#shoppingList .shop__name')].filter(on).map((x) => x.textContent) };
});
const fields = (page) => page.evaluate(() => [...document.querySelectorAll('input, select, textarea')].filter((e) => !['checkbox', 'radio', 'range', 'hidden', 'file', 'color', 'button', 'submit'].includes(e.type))
  .map((e) => [e.id || e.className || e.dataset.f || e.name, parseFloat(getComputedStyle(e).fontSize)]));

(async () => {
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch();

  /* ---------- Test A: no iPhone zoom (every field ≥ 16px, any display / text size; zoom itself still allowed) ---------- */
  { const { ctx, page, errors } = await boot(browser, { width: 390, height: 844 }, 'light');
    const vp = await page.evaluate(() => document.querySelector('meta[name=viewport]').content);
    ok('A: viewport is responsive and does NOT block pinch-zoom', /width=device-width/.test(vp) && /initial-scale=1/.test(vp) && !/maximum-scale|user-scalable\s*=\s*(no|0)/i.test(vp), vp);
    for (const [size, text] of [[100, 'm'], [80, 's'], [90, 'm'], [130, 'xl']]) {
      await page.evaluate(([size, text]) => localStorage.setItem('daymate:display', JSON.stringify({ size, text })), [size, text]);
      await page.reload(); await page.waitForFunction(() => window.DAYMATE && DAYMATE.Store); await page.evaluate(() => { const g = document.querySelector('#authGate'); if (g) g.hidden = true; DAYMATE.Store.setSettings && DAYMATE.Store.setSettings({ onboarded: true }); });
      await go(page, '#/household/shopping');
      // open everything that has fields: a saved list with an item being edited, and a shopping item being edited
      await page.$eval('#view-household [data-action="sl-new"]', (b) => b.click()); await page.waitForSelector('#m-shoplist.is-open');
      // the sheet moves the cursor to List name a moment after opening (two short timers). Under the test clock those can
      // land in the middle of typing, so let them finish and check the text went where it should (a test-only race).
      await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'slName', null, { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(300);
      for (let i = 0; i < 3; i++) { await page.fill('#slAddInput', 'milk'); if ((await page.inputValue('#slAddInput')) === 'milk') break; await page.waitForTimeout(300); }
      await page.press('#slAddInput', 'Enter');
      await page.waitForSelector('#m-shoplist [data-action="sl-item-edit"]', { state: 'attached', timeout: 10000 });
      await page.$eval('#m-shoplist [data-action="sl-item-edit"]', (b) => b.click()); await page.waitForSelector('#m-shoplist .is-editing', { timeout: 10000 });
      const inSheet = await fields(page);
      await page.evaluate(() => DAYMATE.Modal.close('m-shoplist')); await page.waitForTimeout(300);
      await page.$eval('#view-household #shoppingList [data-action="shop-qty-open"]', (b) => b.click()); await page.waitForTimeout(150);
      await page.$eval('#view-household .shop__qtyedit', (b) => b.click()); await page.waitForTimeout(150);
      const all = [...inSheet, ...(await fields(page))];
      const small = all.filter(([, f]) => f < 16).map(([n, f]) => `${n}:${f}px`);
      const need = ['shoppingInput', 'slAddInput', 'slName'].every((id) => all.some(([n]) => n === id)) && all.some(([n]) => n === 'quantity' || /shop__sel/.test(n));
      ok(`A: display ${size}% text ${text}: every text field on the page and in the sheets is 16px or more (${all.length} checked)`, need && !small.length, small.join(', ') || 'missing fields');
    }
    const scaled = await page.evaluate(() => [document.documentElement, document.body].map((e) => { const s = getComputedStyle(e); return `${s.transform}|${s.zoom || '1'}`; }));
    ok('A: nothing scales the page (no transform or zoom on html/body)', scaled.every((x) => /^none\|(1|normal)$/.test(x)), scaled.join(' '));
    ok('A: no page errors', !errors.length, errors.join(' | '));
    await ctx.close();
  }

  /* ---------- Test B + C + E: lists stay visible through every kind of navigation ---------- */
  { const { ctx, page, errors } = await boot(browser, { width: 390, height: 844 }, 'dark');
    await go(page, '#/household/shopping');
    // B1–2: a list called Test Shopping with "2 litres of milk"
    await page.$eval('#view-household [data-action="sl-new"]', (b) => b.click()); await page.waitForSelector('#m-shoplist.is-open');
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'slName', null, { timeout: 5000 }).catch(() => {});
    await page.fill('#slName', 'Test Shopping'); await page.press('#slName', 'Enter'); await page.waitForTimeout(150);
    await page.fill('#slAddInput', '2 litres of milk'); await page.press('#slAddInput', 'Enter'); await page.waitForTimeout(150);
    await page.evaluate(() => DAYMATE.Modal.close('m-shoplist')); await page.waitForTimeout(350);
    let s = await seen(page);
    ok('B: Test Shopping (1 item) shows under Saved lists', s.lists.includes('Test Shopping:1 item'), JSON.stringify(s));
    // B3–5: Meals and back (the bug: everything was gone)
    await tab(page, 'meals'); await tab(page, 'shopping'); s = await seen(page);
    ok('B: Meals → Shopping: the list, its item and the shopping list are all still there', s.panel && s.lists.includes('Test Shopping:1 item') && s.items.includes('Butter') && s.items.includes('Bread'), JSON.stringify(s));
    // every other Household tab, one after another
    for (const t of ['overview', 'chores', 'helpers', 'notes', 'meals', 'shopping']) await tab(page, t);
    s = await seen(page); ok('B: through every Household tab and back: still there', s.panel && s.lists.includes('Test Shopping:1 item') && s.items.length === 2, JSON.stringify(s));
    // B6–8: another main section, then Household › Shopping
    for (const r of ['#/planner', '#/money', '#/', '#/more']) { await go(page, r); await go(page, '#/household/shopping'); s = await seen(page);
      ok(`B: ${r} → Household › Shopping: still there`, s.panel && s.lists.includes('Test Shopping:1 item') && s.items.length === 2, JSON.stringify(s)); }
    // fast, repeated navigation
    for (let i = 0; i < 6; i++) { await page.evaluate((i) => { location.hash = ['#/household/meals', '#/planner', '#/household/shopping', '#/household', '#/money', '#/household/shopping'][i]; }, i); await page.waitForTimeout(60); }
    await page.waitForTimeout(500); s = await seen(page);
    ok('B: quick back-and-forth navigation: still there', s.panel && s.lists.includes('Test Shopping:1 item') && s.items.length === 2, JSON.stringify(s));
    // the Shopping sheet opened from another page still has the list too
    await go(page, '#/planner'); await page.evaluate(() => { const b = document.createElement('button'); b.dataset.action = 'open-shopping'; document.body.appendChild(b); b.click(); b.remove(); }); await page.waitForTimeout(400);
    const sheet = await page.evaluate(() => ({ items: [...document.querySelectorAll('#m-shopping #shoppingList .shop__name')].map((x) => x.textContent), lists: document.querySelectorAll('#m-shopping #shopSaved .slcard').length }));
    ok('B: the Shopping sheet on another page shows the list and saved lists', sheet.items.length === 2 && sheet.lists === 1, JSON.stringify(sheet));
    await page.evaluate(() => DAYMATE.Modal.close('m-shopping')); await page.waitForTimeout(350);
    await go(page, '#/household/shopping'); s = await seen(page);
    ok('B: …and closing it puts it back on the Shopping tab', s.panel && s.lists.length === 1 && s.items.length === 2, JSON.stringify(s));

    // C: open the saved list, add several items, close, reopen
    await openList(page);
    for (const t of ['bread', '6 eggs', '500g mince']) { await page.fill('#slAddInput', t); await page.press('#slAddInput', 'Enter'); await page.waitForTimeout(150); }
    await page.evaluate(() => DAYMATE.Modal.close('m-shoplist')); await page.waitForTimeout(350);
    s = await seen(page); ok('C: closing the sheet: the card shows 4 items straight away', s.lists.includes('Test Shopping:4 items'), JSON.stringify(s));
    await openList(page);
    const names = await page.$$eval('#m-shoplist .slitem .shop__name', (els) => els.map((e) => e.textContent));
    ok('C: reopened: every item is there (milk, bread, eggs, mince)', names.length === 4 && ['milk', 'bread', 'eggs', 'mince'].every((n) => names.some((x) => x.toLowerCase().includes(n))), names.join(', '));
    await page.evaluate(() => DAYMATE.Modal.close('m-shoplist')); await page.waitForTimeout(300);
    await tab(page, 'meals'); await go(page, '#/planner'); await go(page, '#/household/shopping'); s = await seen(page);
    ok('C: away and back: still 4 items', s.lists.includes('Test Shopping:4 items'), JSON.stringify(s));
    await page.reload(); await page.waitForFunction(() => window.DAYMATE && DAYMATE.Store); await page.evaluate(() => { const g = document.querySelector('#authGate'); if (g) g.hidden = true; });
    await go(page, '#/household/shopping'); s = await seen(page);
    ok('C: after a refresh: still 4 items, no duplicates', s.lists.length === 1 && s.lists.includes('Test Shopping:4 items') && (await page.evaluate(() => DAYMATE.Store.state.shoplists.length)) === 1, JSON.stringify(s));

    // E: everything else still works
    await page.$eval('#view-household #shopSaved [data-action="sl-add"]', (b) => b.click()); await page.waitForTimeout(400);
    ok('E: Bread is already on the list, so it asks first', /1 item is already on your list/.test(await page.textContent('#view-household #shopSaved')));
    await page.$eval('#view-household #shopSaved [data-action="sl-add-new"]', (b) => b.click()); await page.waitForTimeout(400);
    const items = await page.evaluate(() => DAYMATE.Store.state.shopping.map((i) => `${i.name}|${i.quantity}|${i.category}`));
    ok('E: Add only new adds milk, eggs and mince with their amounts and aisles (no second Bread)', items.length === 5 && items.filter((x) => /^bread/i.test(x)).length === 1 && items.some((x) => /^milk\|2 litres\|/i.test(x)) && items.some((x) => /^mince\|500g\|/i.test(x)), items.join(' ; '));
    await page.$eval('#view-household [data-action="shop-sort"][data-mode="aisle"]', (b) => b.click()); await page.waitForTimeout(300);
    ok('E: By aisle groups items under aisle headings', (await page.$$('#view-household #shoppingList .shop__head')).length >= 2);
    await page.$eval('#view-household [data-action="shop-sort"][data-mode="added"]', (b) => b.click()); await page.waitForTimeout(300);
    const milk = '#view-household #shoppingList .shop__item:has(.shop__name:text-matches("^milk$", "i"))';
    await page.locator(`${milk} .shop__main`).dispatchEvent('click'); await page.waitForTimeout(150); await page.locator(`${milk} [data-d="1"]`).dispatchEvent('click'); await page.waitForTimeout(150);
    ok('E: How many? still works on an added item ("2 litres" → "3 litres")', (await page.evaluate(() => DAYMATE.Store.state.shopping.find((i) => /^milk$/i.test(i.name)).quantity)) === '3 litres');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    // rename, edit an item, remove an item, delete the list
    await openList(page);
    await page.fill('#slName', 'Weekly'); await page.press('#slName', 'Enter'); await page.waitForTimeout(150);
    await page.$eval('#m-shoplist .slitem:has(.shop__name:text-matches("bread", "i")) [data-action="sl-item-edit"]', (b) => b.click()); await page.waitForTimeout(150);
    await page.fill('#m-shoplist .slitem.is-editing [data-f=quantity]', '2'); await page.$eval('#m-shoplist [data-action="sl-item-save"]', (b) => b.click()); await page.waitForTimeout(150);
    await page.$eval('#m-shoplist .slitem:has(.shop__name:text-matches("eggs", "i")) [data-action="sl-item-remove"]', (b) => b.click()); await page.waitForTimeout(150);
    const L = await page.evaluate(() => DAYMATE.Store.state.shoplists[0]);
    ok('E: rename, edit an item and remove an item all save', L.name === 'Weekly' && L.items.length === 3 && L.items.find((i) => /bread/i.test(i.name)).quantity === '2' && !L.items.some((i) => /eggs/i.test(i.name)), JSON.stringify(L));
    await page.evaluate(() => DAYMATE.Modal.close('m-shoplist')); await page.waitForTimeout(300);
    s = await seen(page); ok('E: the card shows the new name straight away', s.lists.includes('Weekly:3 items'), JSON.stringify(s));
    await openList(page);
    await page.$eval('#m-shoplist [data-action="sl-delete"]', (b) => b.click()); await page.waitForTimeout(300);
    await page.click('#confirmOk'); await page.waitForTimeout(400);
    ok('E: Delete list removes only that saved list; the shopping list keeps its items', (await page.evaluate(() => DAYMATE.Store.state.shoplists.length)) === 0 && (await page.evaluate(() => DAYMATE.Store.state.shopping.length)) === 5);
    ok('B/C/E: no page errors', !errors.length, errors.join(' | '));
    await ctx.close();
  }
  await browser.close(); server.close();
  const p = results.filter(Boolean).length; console.log(`\n${p}/${results.length} passed`); process.exit(p === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
