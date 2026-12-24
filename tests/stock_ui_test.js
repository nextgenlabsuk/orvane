// 0.99.4 Kitchen stock: List · In the kitchen switch, ticking off adds (and a quick untick takes it back), − to Run out,
// Add to list, +, remove/undo, manual add, a partner's tick isn't counted twice, shared rows sync with the circle.
// Fake backend (tests/fake_supabase.js).   Run: node tests/stock_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const SHOTS = process.env.SHOTS;
const L = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', S = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false, at: '2026-12-01T00:00:00Z', v: 1 })); } catch (_) {} });
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/stock-${n}.png` }); };
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
  await page.evaluate(async ({ L, S }) => {
    const DM = window.DAYMATE; const { Store, storage, Account } = DM; const { createSync } = await import('./js/sync.js'); const { session } = await import('./js/session.js');
    const be = window.makeFakeBackend(); window.__be = be; be.seedUser(L, 'free'); be.seedUser(S, 'free');
    be.circles.members.push({ cid: 'c1', uid: L }, { cid: 'c1', uid: S });
    await Store.useAdapter(storage.localAdapter(storage.userCacheKey(L) + ':ui')); Store.setTracking(true);
    session.client = be.client(L); session.user = { id: L }; Account.user = { id: L, email: 'luke@example.com' };
    session.sync = createSync({ client: session.client, user: { id: L }, DM }); await session.sync.sync();
    Store.setSettings({ onboarded: true, name: 'Luke' }); DM.Modal.close('m-welcome');
    window.location.hash = '#/household/shopping';
  }, { L, S });
  await wait(500);
  const stockOf = (name) => page.evaluate((n) => { const s = DAYMATE.Store.state.household.find((h) => h.kind === 'stock' && h.title === n); return s ? s.count : null; }, name);

  await page.waitForSelector('.shop-mode', { state: 'visible', timeout: 15000 }).catch(() => {});   // slow to draw on a busy machine
  ok('List · In the kitchen switch, List on by default', await page.isVisible('.shop-mode') && await page.isVisible('.shop-mode [data-mode="list"].is-on') && await page.isVisible('#shoppingInput'));
  await page.click('.shop-mode [data-mode="stock"]'); await wait(200);
  ok('In the kitchen: list hidden, empty state shown', !(await page.isVisible('#shoppingInput')) && await page.isVisible('#stockInput') && /Nothing in the kitchen yet/.test(await page.textContent('#stockPanel')));
  await page.click('.shop-mode [data-mode="list"]'); await wait(200);

  // tick off adds
  await page.fill('#shoppingInput', '2 packs of Oreos'); await page.press('#shoppingInput', 'Enter'); await wait(200);
  await page.fill('#shoppingInput', 'Milk'); await page.press('#shoppingInput', 'Enter'); await wait(200);
  const tick = async (name) => { await page.click(`.shop__item:has(.shop__name:text-is("${name}")) [data-action="toggle-shop"]`); await wait(250); };
  await tick('Oreos');
  ok('ticking "2 packs of Oreos" off adds Oreos ×2 to the kitchen', await stockOf('Oreos') === 2);
  await tick('Milk');
  ok('ticking Milk adds Milk ×1', await stockOf('Milk') === 1);
  await tick('Milk');
  ok('unticking straight away takes it back (new item removed, not left in Run out)', await stockOf('Milk') === null);
  await tick('Milk'); ok('tick again → back to 1', await stockOf('Milk') === 1);

  // the kitchen view
  await page.click('.shop-mode [data-mode="stock"]'); await wait(250);
  const t1 = await page.textContent('#stockPanel');
  ok('kitchen lists Oreos 2 and Milk 1 by aisle', /Oreos/.test(t1) && /Milk/.test(t1) && /Dairy/.test(t1) && (await page.$$('#stockPanel .stock__item:not(.is-out)')).length === 2);
  await shot('kitchen');
  const step = async (name, d) => { await page.click(`#stockPanel .stock__item:has(.stock__name:text-is("${name}")) [data-action="stock-step"][data-d="${d}"]`); await wait(200); };
  await step('Oreos', -1); ok('− uses one up (Oreos 1)', await stockOf('Oreos') === 1);
  await step('Oreos', -1);
  ok('at 0 it moves to Run out', await stockOf('Oreos') === 0 && await page.isVisible('#stockPanel .stock__item.is-out:has-text("Oreos")'));
  ok('toast: has run out + Add to list', /Oreos has run out/.test(await page.textContent('#toasts')));
  await page.click('#stockPanel .stock__item.is-out:has-text("Oreos") [data-action="stock-relist"]'); await wait(250);
  const onList = await page.evaluate(() => DAYMATE.Store.state.shopping.filter((s) => s.name === 'Oreos' && !s.checked).length);
  ok('Add to list puts Oreos back on the shopping list (once)', onList === 1 && /On your list/.test(await page.textContent('#stockPanel .stock__item.is-out')));
  await shot('runout');
  await page.click('#stockPanel .stock__item.is-out:has-text("Oreos") [data-action="stock-step"]'); await wait(200);
  ok('+ on a run-out item brings it back into the kitchen', await stockOf('Oreos') === 1 && !(await page.$('#stockPanel .stock__item.is-out')));
  // manual add + top up
  await page.fill('#stockInput', '3 tins of beans'); await page.press('#stockInput', 'Enter'); await wait(250);
  ok('manual add: "3 tins of beans" → beans ×3 in Cupboard', await stockOf('beans') === 3 && /Cupboard/.test(await page.textContent('#stockPanel')));
  await page.fill('#stockInput', 'Beans'); await page.press('#stockInput', 'Enter'); await wait(250);
  ok('adding something already there tops it up', await stockOf('beans') === 4);
  // remove + undo
  await step('Milk', -1);
  await page.click('#stockPanel .stock__item.is-out:has-text("Milk") [data-action="stock-remove"]'); await wait(250);
  ok('remove from the kitchen', await stockOf('Milk') === null);
  await page.locator('#toasts > *', { hasText: 'removed from the kitchen' }).locator('button', { hasText: 'Undo' }).click(); await wait(250);
  ok('undo puts it back', await stockOf('Milk') === 0);

  // shared: rows go up with the circle; a partner's tick isn't counted again here
  await page.evaluate(async () => { await (await import('./js/session.js')).session.sync.sync(); });
  const rows = await page.evaluate(() => window.__be.tables.household_info.filter((r) => r.category === 'stock' && !r.deleted_at));
  ok('stock rows sync with the circle (shared with Sonya)', rows.length === 3 && rows.every((r) => r.circle_id === 'c1'), JSON.stringify(rows.map((r) => [r.label, r.circle_id])));
  const before = await stockOf('Oreos');
  await page.evaluate(async (S) => { const be = window.__be; const r = be.tables.shopping_items.find((x) => x.name === 'Oreos' && !x.checked);
    if (r) { r.checked = true; r.updated_at = new Date(Date.now() + 1000).toISOString(); r.synced_at = new Date(Date.now() + 1000).toISOString(); }
    await (await import('./js/session.js')).session.sync.sync(); }, S);
  await wait(300);
  const st = await page.evaluate(() => ({ ticked: DAYMATE.Store.state.shopping.some((s) => s.name === 'Oreos' && s.checked) }));
  ok('a tick that arrives by sync (partner) is not added a second time here', st.ticked && await stockOf('Oreos') === before, `ticked ${st.ticked} oreos ${await stockOf('Oreos')}`);
  // 0.100.1 Add past shopping: a ticked item not in the kitchen yet, and a saved receipt
  await page.evaluate(() => { const S = DAYMATE.Store; S.add('shopping', { name: 'Ketchup', quantity: '', category: 'other', checked: true });
    const d = new Date(); const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    S.add('receipts', { store: 'Aldi', date: ymd, totalPence: 500, items: [{ name: 'Pasta', quantity: 2, pence: 100 }, { name: 'Rice', quantity: 1, pence: 90 }], spendId: '' }); DAYMATE.views.renderAll(); });
  await page.evaluate(() => { const r = DAYMATE.Store.state.household.find((h) => h.kind === 'stock' && h.title === 'Ketchup'); if (r) DAYMATE.Store.remove('household', r.id); DAYMATE.views.renderAll(); });
  await wait(300);
  ok('Add past shopping button shows how many', /Add past shopping\s*3/.test(await page.textContent('[data-action="stock-import"]')), await page.textContent('[data-action="stock-import"]').catch(() => 'none'));
  await page.click('[data-action="stock-import"]'); await wait(300);
  ok('sheet lists Ketchup, Pasta ×2 and Rice, all ticked', await page.isVisible('#m-stockimport') && (await page.$$('#stiBody [data-sti]')).length === 3 && await page.textContent('#stiBody .sti__row:has-text("Pasta") output') === '2');
  await page.uncheck('#stiBody .sti__row:has-text("Rice") input'); await wait(150);
  await page.click('#stiBody .sti__row:has-text("Ketchup") [data-action="sti-step"][data-d="1"]'); await wait(150);
  ok('untick + step: button says Add 2', /Add 2 to the kitchen/.test(await page.textContent('[data-action="sti-add"]')) && await page.isChecked('#stiBody .sti__row:has-text("Ketchup") input'));
  await page.click('[data-action="sti-add"]'); await wait(300);
  ok('adds the chosen ones with their amounts', await stockOf('Ketchup') === 2 && await stockOf('Pasta') === 2 && await stockOf('Rice') === null && !(await page.isVisible('#m-stockimport')));
  await page.locator('#toasts > *', { hasText: 'Added 2 to the kitchen' }).locator('button', { hasText: 'Undo' }).click(); await wait(250);
  ok('undo takes them out again', await stockOf('Ketchup') === null && await stockOf('Pasta') === null);
  await page.click('[data-action="stock-import"]'); await wait(300);
  await page.click('[data-action="sti-add"]'); await wait(300);
  ok('after adding everything, the button goes away', !(await page.$('[data-action="stock-import"]')));

  // the switch is remembered
  await page.reload(); await page.waitForFunction(() => window.DAYMATE); await wait(500);
  await page.evaluate(() => { location.hash = '#/household/shopping'; }); await wait(400);
  ok('In the kitchen is remembered', await page.isVisible('.shop-mode [data-mode="stock"].is-on'));
  ok('no page errors', !errors.length, errors.join(' | '));
  await browser.close(); server.close();
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
