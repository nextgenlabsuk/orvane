// 0.99.6 Bold is the look for everyone: on by default on a normal phone (no setting saved), before paint, light and dark;
// Settings › Appearance › Bold look turns the classic look back on (and remembers it); turning it on again clears the choice;
// a non-admin never keeps the Ledger test look. Test browsers normally keep the classic look; this test opts in with
// localStorage hivora:boldInTests = 1 to see what a real phone sees.   Run: node tests/bold_default_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(); const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('hivora:boldInTests', '1'); localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false, at: '2026-12-01T00:00:00Z', v: 1 })); } catch (_) {} });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  // what the page looks like before any script of the app runs
  await page.goto(base, { waitUntil: 'commit' }); await page.waitForSelector('html[data-preview]', { state: 'attached', timeout: 5000 }).catch(() => {});
  ok('before paint: a phone with nothing saved gets Bold', (await page.evaluate(() => document.documentElement.dataset.preview)) === 'bold');
  await page.waitForFunction(() => window.DAYMATE);
  const state = () => page.evaluate(() => ({ attr: document.documentElement.dataset.preview || '', css: !!document.querySelector('link#previewCss[href="preview-bold.css"]'), saved: localStorage.getItem('hivora:preview') }));
  let s = await state();
  ok('Bold on by default: look + its styles, nothing saved', s.attr === 'bold' && s.css && s.saved === null, JSON.stringify(s));
  const signIn = (isAdmin, uid) => page.evaluate(async ({ isAdmin, uid }) => {
    const { session } = await import('./js/session.js');
    session.client = { rpc: async (n) => (n === 'is_admin' ? { data: isAdmin, error: null } : { data: null, error: { code: '42501', message: 'not_authorised' } }) };
    DAYMATE.Store.setSettings({ onboarded: true, name: 'Luke' });
    DAYMATE.Account.authResolved = true; DAYMATE.Account.user = { id: uid, email: 'someone@example.com' };
    location.hash = '#/home'; await new Promise((r) => setTimeout(r, 50)); location.hash = '#/more';
  }, { isAdmin, uid });
  await signIn(false, 'user-1');
  await page.waitForTimeout(400);
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('.td-card, .overview, .card')).borderRadius);
  ok('Bold styles applied (28px cards)', /28px/.test(bg), bg);
  // Settings › Appearance
  await page.evaluate(() => { location.hash = '#/more/appearance'; }); await page.waitForTimeout(500);
  ok('Appearance has a Bold look switch, on', (await page.getAttribute('[data-action="look-bold"]', 'aria-checked')) === 'true');
  await page.click('[data-action="look-bold"]'); await page.waitForTimeout(300);
  s = await state();
  ok('turning it off gives the classic look, remembered as "off"', !s.attr && !s.css && s.saved === 'off' && (await page.getAttribute('[data-action="look-bold"]', 'aria-checked')) === 'false', JSON.stringify(s));
  await page.reload(); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(300);
  ok('classic look survives a reload (no Bold flash)', !(await state()).attr);
  await signIn(false, 'user-1'); await page.waitForTimeout(300);
  await page.evaluate(() => { location.hash = '#/more/appearance'; }); await page.waitForTimeout(500);
  await page.click('[data-action="look-bold"]'); await page.waitForTimeout(300);
  s = await state();
  ok('turning it back on: Bold, and the saved choice is cleared (follows the default again)', s.attr === 'bold' && s.css && s.saved === null, JSON.stringify(s));
  // dark mode keeps Bold
  await page.evaluate(() => { const r = document.querySelector('[data-theme-pick="dark"]'); if (r) r.click(); }); await page.waitForTimeout(300);
  ok('dark mode: still Bold', (await state()).attr === 'bold' && (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
  // a non-admin with the Ledger test look saved: Settings puts them back on the default
  await page.evaluate(async () => { localStorage.setItem('hivora:preview', 'ledger'); const { applyPreview } = await import('./js/preview.js'); applyPreview();
    const { session } = await import('./js/session.js'); session.client = { rpc: async (n) => (n === 'is_admin' ? { data: false, error: null } : { data: null, error: { code: '42501' } }) };
    DAYMATE.Account.authResolved = true; DAYMATE.Account.user = { id: 'user-9', email: 'x@example.com' }; location.hash = '#/home'; await new Promise((r) => setTimeout(r, 50)); location.hash = '#/more'; });
  await page.waitForTimeout(600);
  s = await state();
  ok('non-admin with Ledger saved → back to Bold', s.attr === 'bold' && s.saved === null, JSON.stringify(s));
  ok('no page errors', !errors.length, errors.join(' | '));
  await browser.close(); server.close();
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
