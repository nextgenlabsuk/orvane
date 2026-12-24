// 0.100.5 regression: opening the app with Shopping set to "In the kitchen" (saved on the phone) must start Kitchen stock
// and keep every button working. 0.100.1 used past() before it was defined during start-up, so it failed to start.
// Run: node tests/stock_startup_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app'); const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  -> ' + d}`); };
(async () => {
  await new Promise((r) => server.listen(0, r)); const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  // the saved choice is there BEFORE the app starts, plus kitchen items and a saved receipt (so "Add past shopping" has work to do)
  await ctx.addInitScript(() => { try { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
    localStorage.setItem('daymate:prefs', JSON.stringify({ shopMode: 'stock' })); localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false, at: '2026-12-01T00:00:00Z', v: 1 })); } catch (_) {} });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (/failed to start|hook failed/i.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await page.goto(`http://localhost:${server.address().port}/`); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { const S = DAYMATE.Store; S.setSettings({ onboarded: true, name: 'Luke' });
    S.add('household', { kind: 'stock', title: 'Eggs', text: '', count: 6, cat: 'dairy' });
    S.add('shopping', { name: 'Bread', quantity: '', category: 'bakery', checked: true }); });
  // start again with that data and the kitchen choice saved
  await page.reload(); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(400);
  await page.evaluate(() => { DAYMATE.Modal.close('m-welcome'); document.querySelector('#splash')?.remove(); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); location.hash = '#/household/shopping'; });
  await page.waitForTimeout(600);
  ok('Kitchen stock started without errors', !errs.length, errs.join(' | '));
  ok('the kitchen view is drawn (input, Eggs, Add past shopping)', await page.isVisible('#stockInput') && /Eggs/.test(await page.textContent('#stockPanel')) && await page.isVisible('[data-action="stock-import"]'));
  await page.evaluate(() => document.querySelector('#stockPanel [data-action="stock-step"][data-d="1"]').click()); await page.waitForTimeout(200);
  ok('+ works', await page.evaluate(() => DAYMATE.Store.state.household.find((h) => h.title === 'Eggs').count) === 7);
  await page.evaluate(() => document.querySelector('.shop-mode [data-mode="list"]').click()); await page.waitForTimeout(300);
  ok('List button works: the shopping list shows again', await page.isVisible('#shoppingInput') && /Bread/.test(await page.textContent('#shopPanel')));
  await page.evaluate(() => document.querySelector('.shop-mode [data-mode="stock"]').click()); await page.waitForTimeout(300);
  ok('In the kitchen button works', await page.isVisible('#stockInput'));
  await b.close(); server.close();
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
