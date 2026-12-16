/* 0.76.0 Test D: saved shopping lists through navigation while online, offline and on reconnecting (fake Supabase), plus
   the first sync on a new device showing "Getting your saved lists" instead of an empty state. Run: node tests/shoplists_nav_sync_test.js */
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
  // signed in on device 1, synced, app showing
  await page.evaluate(async () => {
    const DM = window.DAYMATE; const { Store, storage } = DM; const { createSync } = await import('./js/sync.js');
    const be = window.makeFakeBackend(); const UA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; be.seedUser(UA);
    await Store.useAdapter(storage.localAdapter(storage.userCacheKey(UA) + ':d1')); Store.setTracking(true);
    const s = createSync({ client: be.client(UA), user: { id: UA, email: UA }, DM }); await s.sync();
    window.__T = { be, s, UA, createSync };
    const g = document.querySelector('#authGate'); if (g) g.hidden = true; if (Store.setSettings) Store.setSettings({ onboarded: true });
    Store.add('shopping', { name: 'Butter', quantity: '', category: 'dairy', checked: false });
  });
  const go = async (h) => { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(400); };
  const tab = async (t) => { await page.$eval(`#view-household .hh-tab[data-tab="${t}"]`, (b) => b.click()); await page.waitForTimeout(350); };
  const seen = () => page.evaluate(() => { const v = document.querySelector('#view-household'), on = (el) => !!el && el.offsetParent !== null;
    return { lists: [...v.querySelectorAll('#shopSaved .slcard')].filter(on).map((c) => `${c.querySelector('strong').textContent}:${c.querySelector('small').textContent}`), items: [...v.querySelectorAll('#shoppingList .shop__name')].filter(on).map((x) => x.textContent), text: (v.querySelector('#shopSaved') || {}).innerText || '' }; });
  const cloud = () => page.evaluate(() => { const t = window.__T.be.tables; return { lists: (t.shopping_lists || []).filter((r) => !r.deleted_at).map((r) => `${r.name}:${(r.items || []).length}`), items: (t.shopping_items || []).filter((r) => !r.deleted_at).map((r) => r.name) }; });
  const sync = () => page.evaluate(() => window.__T.s.sync());

  await go('#/household/shopping');
  await page.$eval('#view-household [data-action="sl-new"]', (b) => b.click()); await page.waitForSelector('#m-shoplist.is-open');
  await page.fill('#slName', 'Sync test'); await page.press('#slName', 'Enter'); await page.waitForTimeout(120);
  for (const t of ['2 litres of milk', 'bread']) { await page.fill('#slAddInput', t); await page.press('#slAddInput', 'Enter'); await page.waitForTimeout(120); }
  await page.evaluate(() => DAYMATE.Modal.close('m-shoplist')); await page.waitForTimeout(300);
  await tab('meals'); await tab('shopping');
  ok('D online: after Meals → Shopping the new list is still showing', (await seen()).lists.includes('Sync test:2 items'), JSON.stringify(await seen()));
  ok('D online: it reached the account once, with both items', (await sync()) && JSON.stringify((await cloud()).lists) === JSON.stringify(['Sync test:2']), JSON.stringify(await cloud()));

  // offline: change things, move around, nothing disappears
  await page.evaluate(() => { window.__T.be.offline = true; });
  await page.$eval('#view-household #shopSaved [data-action="sl-open"]', (b) => b.click()); await page.waitForSelector('#m-shoplist.is-open');
  await page.fill('#slAddInput', '6 eggs'); await page.press('#slAddInput', 'Enter'); await page.waitForTimeout(120);
  await page.evaluate(() => DAYMATE.Modal.close('m-shoplist')); await page.waitForTimeout(300);
  await page.fill('#shoppingInput', 'Teabags'); await page.press('#shoppingInput', 'Enter'); await page.waitForTimeout(200);
  const offOk = await sync();
  await go('#/planner'); await go('#/household/meals'); await go('#/household/shopping');
  let s = await seen();
  ok('D offline: the sync fails quietly (no network) …', offOk === false);
  ok('D offline: … but the list (3 items) and the shopping list (incl. Teabags) are all still showing after moving around', s.lists.includes('Sync test:3 items') && s.items.includes('Teabags') && s.items.includes('Butter'), JSON.stringify(s));
  ok('D offline: nothing is in the account yet', JSON.stringify((await cloud()).lists) === JSON.stringify(['Sync test:2']) && !(await cloud()).items.includes('Teabags'));

  // reconnect
  await page.evaluate(() => { window.__T.be.offline = false; });
  ok('D reconnect: the sync goes through', await sync());
  const c = await cloud();
  ok('D reconnect: the account has the list once, with all 3 items, and Teabags once', JSON.stringify(c.lists) === JSON.stringify(['Sync test:3']) && c.items.filter((n) => n === 'Teabags').length === 1, JSON.stringify(c));
  s = await seen();
  ok('D reconnect: the phone shows the same, no duplicates', s.lists.length === 1 && s.lists[0] === 'Sync test:3 items' && s.items.filter((n) => n === 'Teabags').length === 1 && (await page.evaluate(() => DAYMATE.Store.state.shoplists.length)) === 1, JSON.stringify(s));
  // a second sync changes nothing
  await sync(); ok('D: syncing again changes nothing (no duplicates, nothing lost)', JSON.stringify(await cloud()) === JSON.stringify(c));

  // a new device: while the first sync runs it says it's getting your lists, not "nothing here"
  const firstState = await page.evaluate(async () => {
    const DM = window.DAYMATE, { Store, storage } = DM, T = window.__T; T.s.stop();
    await Store.useAdapter(storage.localAdapter(storage.userCacheKey(T.UA) + ':d2')); Store.setTracking(true);
    localStorage.removeItem(`daymate:cursor:${T.UA}`);   // a new device has no sync bookmarks
    T.s = T.createSync({ client: T.be.client(T.UA), user: { id: T.UA, email: T.UA }, DM });
    DM.Account.set({ syncState: 'syncing' });
    return { first: DM.Account.firstSync, lists: Store.state.shoplists.length };
  });
  await go('#/household/meals'); await go('#/household/shopping');
  s = await seen();
  ok('D new device: before the first sync it says it is getting your lists (not "no lists")', firstState.first === true && firstState.lists === 0 && /Getting your saved lists/.test(s.text) && !/Reusable lists for the things/.test(s.text), JSON.stringify({ firstState, text: s.text.slice(0, 120) }));
  await sync(); await page.waitForTimeout(300); s = await seen();
  ok('D new device: after the first sync the list is there with all 3 items', s.lists.includes('Sync test:3 items') && !(await page.evaluate(() => DAYMATE.Account.firstSync)), JSON.stringify(s));
  ok('D: no page errors', !errors.length, errors.join(' | '));
  await browser.close(); server.close();
  const p = results.filter(Boolean).length; console.log(`\n${p}/${results.length} passed`); process.exit(p === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
