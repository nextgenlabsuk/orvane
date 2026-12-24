/* 0.100.3 Find duplicates on the real app (fixed date Fri 18 Dec 2026): Phones set up to repeat twice (once by Sonya,
   once by Luke), Milk twice on the shopping list, Universal pay twice. Run: node tests/duplicates_ui_test.js (SHOTS=/dir) */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  -> ' + String(d).slice(0, 400)}`); };
const SHOTS = process.env.SHOTS || '';

async function boot(browser) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { const Base = window.Date, off = new Base('2026-12-18T10:00:00').getTime() - Base.now();
    class D extends Base { constructor(...a) { if (a.length) super(...a); else super(Base.now() + off); } static now() { return Base.now() + off; } } D.__orvaneFrozen = true; window.Date = D;
    try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false, at: '2026-12-01T00:00:00Z', v: 1 })); localStorage.setItem('daymate:theme', 'light'); localStorage.setItem('hivora:boldInTests', '1'); } catch (_) {} });
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:${server.address().port}/`); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ name: 'Luke', onboarded: true }); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st);
    DAYMATE.Account.set({ user: { id: 'L', email: 'a@b.c' }, circle: { id: 'c1', members: [{ id: 'L', name: 'Luke', me: true }, { id: 'S', name: 'Sonya', me: false }] }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false } });
    const S = DAYMATE.Store;
    const bill = (title, date, pence, o) => { const b = S.add('reminders', { kind: 'bill', category: 'bills', repeat: 'monthly', important: false, time: '', note: '', done: false, title, date, ...o }); S.add('household', { kind: 'amount', title: b.id, text: '', pence, dd: true }); return b; };
    window.__son = bill('Phones', '2026-11-24', 5225, { done: true, ownerId: 'S', circleId: 'c1' }).id;
    window.__luke = bill('Phones', '2027-01-24', 5225, {}).id;
    S.add('household', { kind: 'income', title: 'Universal', text: '', pence: 201380, freq: 'monthly', date: '2026-12-14' });
    S.add('household', { kind: 'income', title: 'Universal', text: '', pence: 201380, freq: 'monthly', date: '2026-12-14' });
    S.add('shopping', { name: 'Milk', quantity: '', category: 'dairy', checked: false }); S.add('shopping', { name: 'milk', quantity: '2', category: 'dairy', checked: false }); });
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}
const go = async (page, h) => { await page.evaluate((h) => { location.hash = '#/x'; location.hash = h; }, h); await page.waitForTimeout(450); };
const txt = async (page, sel) => ((await page.textContent(sel).catch(() => '')) || '').replace(/\s+/g, ' ');
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); } };

(async () => {
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch();
  const { page, errors } = await boot(browser);
  await go(page, '#/money');
  ok('Money nudges: 2 bills or pay look doubled', /2 bills or pay look doubled/.test(await txt(page, '.dup-nudge')), await txt(page, '.dup-nudge'));
  await page.click('.dup-nudge'); await page.waitForTimeout(500);
  ok('the nudge opens Settings › Find duplicates', await page.evaluate(() => location.hash) === '#/more/duplicates' && await page.isVisible('.sp-body[data-page="duplicates"]'));
  const body = await txt(page, '.sp-body');
  ok('three groups: Phones, Universal, Milk', (await page.$$('.dup')).length === 3 && /Phones/.test(body) && /Universal/.test(body) && /Milk/.test(body), body.slice(0, 300));
  ok('Phones shows who added each copy and the amount', /Added by Sonya/.test(body) && /Added by You/.test(body) && /£52\.25 · Direct debit/.test(body), body.slice(0, 500));
  await shot(page, 'duplicates');
  await page.click(`.dup:has(.dup__title:text-is("Phones")) .dup__item:has-text("Added by You") [data-action="dup-delete"]`); await page.waitForTimeout(400);
  const ph = await page.evaluate(() => ({ luke: !!DAYMATE.Store.get('reminders', window.__luke), son: DAYMATE.Store.get('reminders', window.__son) }));
  ok('deleting Luke’s copy removes his Jan bill and keeps Sonya’s', !ph.luke && ph.son && ph.son.repeat === 'monthly', JSON.stringify(ph));
  ok('Phones is gone from the list', !(await page.$('.dup__title:text-is("Phones")')) && (await page.$$('.dup')).length === 2);
  await page.locator('#toasts > *', { hasText: 'copy deleted' }).locator('button', { hasText: 'Undo' }).click(); await page.waitForTimeout(400);
  ok('Undo brings it back', await page.evaluate(() => !!DAYMATE.Store.get('reminders', window.__luke)) && (await page.$$('.dup')).length === 3);
  await page.locator('.dup:has(.dup__title:text-is("Milk")) [data-action="dup-delete"]').nth(1).click(); await page.waitForTimeout(400);
  ok('one Milk deleted, one left', await page.evaluate(() => DAYMATE.Store.state.shopping.filter((i) => /milk/i.test(i.name)).length) === 1);
  await page.locator('.dup:has(.dup__title:text-is("Universal")) [data-action="dup-delete"]').nth(1).click(); await page.waitForTimeout(400);
  await page.click(`.dup:has(.dup__title:text-is("Phones")) .dup__item:has-text("Added by Sonya") [data-action="dup-delete"]`); await page.waitForTimeout(400);
  const son = await page.evaluate(() => DAYMATE.Store.get('reminders', window.__son));
  ok('deleting Sonya’s copy keeps her paid November but stops it repeating', son && son.done && son.repeat === '', JSON.stringify(son));
  ok('all sorted: "No duplicates found"', /No duplicates found/.test(await txt(page, '.sp-body')), await txt(page, '.sp-body'));
  await go(page, '#/money');
  ok('Money nudge gone', !(await page.$('.dup-nudge')));
  await go(page, '#/more/privacy');
  ok('Settings › Privacy & Data has a Find duplicates row', await page.isVisible('a[href="#/more/duplicates"]'));
  ok('no page errors', !errors.length, errors.join(' | '));
  await browser.close(); server.close();
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
