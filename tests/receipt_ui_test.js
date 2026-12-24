// 0.99.2 Scan a receipt: button in Shopping, Premium gate, review sheet (matches, untick, tick off, save as list, log spending, undo),
// errors. The server is stubbed (functions.invoke); its own checks are in assistant_limits_test.mjs.   Run: node tests/receipt_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const SHOTS = process.env.SHOTS;
const L = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PHOTO = path.join(ROOT, 'assets', 'brand', 'hivora-mark-192.png');
const RECEIPT = { isReceipt: true, store: 'Morrisons', totalPence: 3997, items: [
  { name: 'Hovis bread', quantity: 2, pence: 278 }, { name: 'Icing sugar', quantity: 1, pence: 250 }, { name: 'Monster Ultra', quantity: 1, pence: 1000 }, { name: 'Oreo original twin', quantity: 1, pence: 200 }] };

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false, at: '2026-12-01T00:00:00Z', v: 1 })); } catch (_) {} });
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/receipt-${n}.png` }); };
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
  await page.evaluate(async ({ L, RECEIPT }) => {
    const DM = window.DAYMATE; const { Store, storage, Account } = DM; const { createSync } = await import('./js/sync.js'); const { session } = await import('./js/session.js');
    const be = window.makeFakeBackend(); window.__be = be; be.seedUser(L, 'free');
    await Store.useAdapter(storage.localAdapter(storage.userCacheKey(L) + ':ui')); Store.setTracking(true);
    session.client = be.client(L); session.user = { id: L }; Account.user = { id: L, email: 'luke@example.com' };
    session.sync = createSync({ client: session.client, user: { id: L }, DM }); await session.sync.sync();
    // the server, stubbed: records what was sent, answers with window.__reply
    window.__sent = []; window.__reply = { data: { receipt: RECEIPT, plan: 'premium', used: 3, limit: 15 }, error: null };
    session.client.functions.invoke = async (fn, o) => { window.__sent.push({ fn, body: o.body }); await new Promise((r) => setTimeout(r, 150)); return window.__reply; };
    Store.setSettings({ onboarded: true, name: 'Luke' }); DM.Modal.close('m-welcome');
    Store.add('shopping', { name: 'Oreos', quantity: '2 packs', category: 'other', checked: false });
    Store.add('shopping', { name: 'Bread', quantity: '', category: 'bakery', checked: false });
    Store.add('shopping', { name: 'Milk', quantity: '', category: 'dairy', checked: false });
    window.location.hash = '#/household/shopping';
  }, { L, RECEIPT });
  await wait(500);

  await page.waitForSelector('.shop__scan', { state: 'visible', timeout: 15000 }).catch(() => {});   // can be slow to draw when the machine is busy
  ok('Scan a receipt button in Shopping', await page.isVisible('[data-action="receipt-scan"]'));
  // free: Premium sheet, no photo picker, nothing sent
  await page.click('.shop__scan'); await wait(400);
  ok('free: opens Premium, not the camera', await page.isVisible('#m-premium') && !(await page.evaluate(() => window.__sent.length)));
  ok('Premium sheet lists Scan a receipt', /Scan a receipt/.test(await page.textContent('#m-premium')));
  await page.evaluate(() => DAYMATE.Modal.close('m-premium')); await wait(300);

  // Premium
  await page.evaluate(async () => { const be = window.__be; be.settings.entitlements.find((e) => e.user_id === 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa').plan = 'premium'; await (await import('./js/session.js')).session.sync.sync(); DAYMATE.Account.entitlement = { plan: 'premium', status: 'active' }; DAYMATE.views.renderAll(); });
  await wait(300);
  const premiumNow = await page.evaluate(() => DAYMATE.Account.getPlan());
  if (premiumNow !== 'premium') await page.evaluate(() => { const A = DAYMATE.Account; A.getPlan = () => 'premium'; A.planKnown = () => true; });
  let chooser = page.waitForEvent('filechooser');
  await page.click('.shop__scan'); const fc = await chooser;
  ok('premium: photo picker opens', !!fc);
  await fc.setFiles(PHOTO);
  await page.waitForSelector('#m-receipt:not([hidden])');
  ok('reading message shown while waiting', /Reading your receipt/.test(await page.textContent('#rcBody')));
  await page.waitForSelector('.rc-items');
  const sent = await page.evaluate(() => window.__sent[0]);
  ok('sent to the assistant function as action receipt', sent && sent.fn === 'assistant' && sent.body.action === 'receipt' && sent.body.mime === 'image/jpeg');
  ok('photo sent as plain base64 JPEG (shrunk on the phone)', sent && /^\/9j\//.test(sent.body.image) && !/^data:/.test(sent.body.image));
  const txt = await page.textContent('#rcBody');
  ok('summary: store, total, count', /Morrisons/.test(txt) && /£39\.97/.test(txt) && /4 items/.test(txt));
  ok('items listed with amounts', (await page.$$('.rc-item')).length === 4 && /Hovis bread/.test(txt) && /£2\.78/.test(txt) && /×2/.test(txt));
  const tags = await page.$$eval('.rc-tag', (e) => e.map((x) => x.textContent.trim()));
  ok('matches shown: Oreos and Bread on your list', tags.length === 2 && tags.some((t) => /Oreos/.test(t)) && tags.some((t) => /Bread/.test(t)), JSON.stringify(tags));
  ok('tick off offered for 2, on by default', /Tick off 2 on your shopping list/.test(txt) && await page.isChecked('[data-rc-opt="tick"]'));
  ok('log spending on by default; save as list off', await page.isChecked('[data-rc-opt="spend"]') && !(await page.isChecked('[data-rc-opt="save"]')));
  ok('AI messages left shown', /12 of 15 Hivora AI messages left today/.test(txt));
  await shot('review');
  // untick Bread's line → only 1 to tick off
  await page.click('[data-rc-keep="0"]');
  ok('unticking a line updates the count', /Tick off 1 on your shopping list/.test(await page.textContent('#rcBody')) && await page.$('.rc-item.is-off'));
  ok('0.100.1 kitchen: "Add the other 2 to the kitchen", on by default', /Add the other 2 to the kitchen/.test(await page.textContent('#rcBody')) && await page.isChecked('[data-rc-opt="kitchen"]'));
  await page.click('[data-rc-opt="save"]');
  ok('save as list shows the name box', await page.inputValue('#rcListName') !== '' && /Morrisons/.test(await page.inputValue('#rcListName')));
  await page.fill('#rcListName', 'Big shop');
  await page.click('[data-action="receipt-done"]'); await wait(400);
  const st1 = await page.evaluate(() => { const S = DAYMATE.Store.state; return {
    oreos: S.shopping.find((s) => s.name === 'Oreos').checked, bread: S.shopping.find((s) => s.name === 'Bread').checked, milk: S.shopping.find((s) => s.name === 'Milk').checked,
    list: S.shoplists.find((l) => l.name === 'Big shop'), spend: S.household.filter((h) => h.kind === 'spend') }; });
  ok('Done: Oreos ticked off', st1.oreos === true);
  ok('Done: unticked line (Bread) left alone; Milk not bought stays', st1.bread === false && st1.milk === false);
  ok('Done: saved list with the kept items only', st1.list && st1.list.items.length === 3 && !st1.list.items.some((i) => /Hovis/.test(i.name)) && st1.list.items.some((i) => i.name === 'Icing sugar' && i.category === 'pantry'), JSON.stringify(st1.list));
  const rc1 = await page.evaluate(() => DAYMATE.Store.state.receipts[0]);
  ok('0.99.3 Done: receipt kept (kept lines only, linked to the spending)', rc1 && rc1.store === 'Morrisons' && rc1.totalPence === 3997 && rc1.items.length === 3 && rc1.spendId === st1.spend[0].id, JSON.stringify(rc1));
  ok('Done: £39.97 logged as Food & drink spending today', st1.spend.length === 1 && st1.spend[0].pence === 3997 && st1.spend[0].cat === 'food' && st1.spend[0].title === 'Morrisons');
  ok('sheet closed + toast says what happened', !(await page.isVisible('#m-receipt')) && /ticked off.*saved as “Big shop”.*2 in the kitchen.*£39\.97 logged.*kept in Receipts/.test(await page.textContent('#toasts')), await page.textContent('#toasts'));
  const kit = await page.evaluate(() => DAYMATE.Store.state.household.filter((h) => h.kind === 'stock').map((h) => `${h.title}:${h.count}`).sort().join());
  ok('0.100.1 kitchen: the rest of the receipt went in once, the ticked Oreos via the list (no double count), the unticked line not at all', kit === 'Icing sugar:1,Monster Ultra:1,Oreos:2', kit);
  await shot('done');
  await page.click('#toasts [data-action], #toasts button'); await wait(300);
  const st2 = await page.evaluate(() => { const S = DAYMATE.Store.state; return { oreos: S.shopping.find((s) => s.name === 'Oreos').checked, list: !!S.shoplists.find((l) => l.name === 'Big shop'), spend: S.household.filter((h) => h.kind === 'spend').length, receipts: S.receipts.length }; });
  ok('Undo puts everything back (receipt too)', st2.oreos === false && !st2.list && st2.spend === 0 && st2.receipts === 0, JSON.stringify(st2));
  ok('0.100.1 Undo empties the kitchen again', await page.evaluate(() => DAYMATE.Store.state.household.filter((h) => h.kind === 'stock').length) === 0);

  // same receipt again today: spending not ticked by default (no double logging)
  await page.evaluate(() => { const S = DAYMATE.Store; S.add('household', { kind: 'spend', title: 'Morrisons', text: '', pence: 3997, date: DAYMATE.helpers.todayStr(), cat: 'food' }); });
  chooser = page.waitForEvent('filechooser'); await page.click('.shop__scan'); await (await chooser).setFiles(PHOTO); await page.waitForSelector('.rc-items');
  await page.click('[data-action="receipt-done"]'); await wait(300);
  chooser = page.waitForEvent('filechooser'); await page.click('.shop__scan'); await (await chooser).setFiles(PHOTO); await page.waitForSelector('.rc-items');
  ok('same receipt again today: Log spending off by default', !(await page.isChecked('[data-rc-opt="spend"]')));
  await page.evaluate(() => DAYMATE.Modal.close('m-receipt')); await wait(300);

  // 0.99.3 Receipts in Money › Expenses
  const nR = await page.evaluate(() => DAYMATE.Store.state.receipts.length);
  ok('receipt kept from the later scan that was finished with Done (not the one closed)', nR === 1, String(nR));
  ok('Past receipts link in Shopping', await page.isVisible('[data-action="receipt-list"]'));
  await page.click('[data-action="receipt-list"]'); await wait(500);
  ok('Past receipts opens Money › Expenses › Receipts', await page.evaluate(() => location.hash) === '#/money' && await page.isVisible('.mn-page[data-tab="receipts"]') && await page.isVisible('.mn-sub__btn.is-on[data-tab="receipts"]'));
  const rtxt = await page.textContent('.mn-page[data-tab="receipts"]');
  ok('month heading with count and total', /December 2026|[A-Z][a-z]+ 20\d\d/.test(rtxt) && /£39\.97/.test(rtxt) && (await page.$$('.rc-row')).length === 1, rtxt.slice(0, 200));
  await shot('receipts-list');
  await page.click('.rc-row'); await page.waitForSelector('#m-rcview:not([hidden])');
  const vtxt = await page.textContent('#rcvBody');
  ok('receipt opens: title, items, prices, linked spending', /Morrisons/.test(await page.textContent('#rcvTitle')) && /Hovis bread/.test(vtxt) && /£2\.78/.test(vtxt) && (await page.$$('#rcvBody .rc-item')).length === 4);
  await shot('receipt-view');
  const before = await page.evaluate(() => DAYMATE.Store.state.shopping.length);
  await page.click('[data-action="receipt-reshop"]'); await wait(300);
  const after = await page.evaluate(() => ({ n: DAYMATE.Store.state.shopping.length, bread: DAYMATE.Store.state.shopping.find((s) => s.name === 'Hovis bread') }));
  ok('Add all to shopping list adds what isn’t waiting there (with ×2)', after.n > before && after.bread && after.bread.quantity === '2' && after.bread.category === 'bakery', JSON.stringify(after));
  await page.click('.rc-row'); await page.waitForSelector('#m-rcview:not([hidden])');
  await page.click('[data-action="receipt-savelist"]'); await wait(300);
  ok('Save as a list from a past receipt', await page.evaluate(() => DAYMATE.Store.state.shoplists.some((l) => /^Morrisons /.test(l.name) && l.items.length === 4)));
  await page.click('.rc-row'); await page.waitForSelector('#m-rcview:not([hidden])');
  await page.click('[data-action="receipt-delete"]'); await wait(300);
  ok('Delete receipt (empty state with Scan button)', await page.evaluate(() => DAYMATE.Store.state.receipts.length) === 0 && !(await page.$('.rc-row')) && await page.isVisible('.rc-empty [data-action="receipt-scan"]'));
  await page.locator('#toasts > *', { hasText: 'Receipt deleted' }).locator('button', { hasText: 'Undo' }).click(); await wait(300);
  ok('Undo brings it back', await page.evaluate(() => DAYMATE.Store.state.receipts.length) === 1);
  await page.evaluate(async () => { await (await import('./js/session.js')).session.sync.sync(); });
  const rows = await page.evaluate(() => (window.__be.tables.receipts || []).filter((r) => !r.deleted_at));
  ok('receipts sync to the account (private: no circle)', rows.length === 1 && rows.every((r) => !r.circle_id && r.store === 'Morrisons' && Array.isArray(r.items)), JSON.stringify(rows.map((r) => r.store)));
  await page.evaluate(() => { location.hash = '#/household/shopping'; }); await wait(300);

  // errors
  const errCase = async (reply, re, name) => {
    await page.evaluate((r) => { window.__reply = r && r.errCode ? { data: null, error: { context: { json: async () => ({ error: r.errCode }) } } } : r; }, reply);
    const c = page.waitForEvent('filechooser'); await page.click('.shop__scan'); await (await c).setFiles(PHOTO);
    await page.waitForSelector('.rc-err'); ok(name, re.test(await page.textContent('#rcBody')) && !!(await page.$('#rcBody [data-action="receipt-again"]')), await page.textContent('#rcBody'));
    await page.evaluate(() => DAYMATE.Modal.close('m-receipt')); await wait(250);
  };
  const errOf = (code) => ({ errCode: code });
  await errCase({ data: { receipt: { isReceipt: false, store: '', totalPence: null, items: [] }, used: 3, limit: 15 }, error: null }, /doesn’t look like a receipt/, 'not a receipt: clear message');
  await errCase(errOf('consent_required'), /needs your OK first/, 'no AI agreement: explained');
  await errCase(errOf('limit_reached'), /today’s Hivora AI messages/, 'limit reached: explained');
  await errCase({ data: null, error: { message: 'Failed to fetch' } }, /Check your connection/, 'network error: explained');
  await page.evaluate(() => { location.hash = '#/home'; }); await wait(200);
  ok('no page errors', !errors.length, errors.join(' | '));
  await browser.close(); server.close();
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
