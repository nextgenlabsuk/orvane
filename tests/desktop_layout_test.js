// Wide-screen scaling (the glance row was removed in 0.85.0). Run: node tests/desktop_layout_test.js
const { chromium } = require('playwright'); const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); f.endsWith(path.join('js', 'config.js')) ? r.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(r); });
const results = []; const ok = (n, c, d = '') => results.push([n, !!c, d]);
// 0.64.0: honeycomb tiles sit 30px lower every other one, so tiles within 40px of each other share a row
const rowsOf = (t) => { const tops = t.map((x) => x.top).sort((a, b) => a - b); return tops.length ? tops.filter((y, i) => i === 0 || y - tops[i - 1] > 40).length : 0; };
(async () => {
  await new Promise((r) => srv.listen(0, r)); const base = `http://localhost:${srv.address().port}/`; const browser = await chromium.launch();
  const open = async (w, h) => {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 700 }); await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
    await ctx.addInitScript(() => { try { localStorage.setItem('daymate:getting-started', '{"dismissed":true}'); localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); } catch (_) {} });
    const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
    try { await page.fill('#welcomeName', 'Alex'); await page.click('#welcomeForm button[type=submit]'); } catch (_) {} await page.waitForTimeout(500);
    return { ctx, page, errors };
  };
  const tiles = (page) => page.evaluate(() => [...document.querySelectorAll('.glance .gtile')].map((e) => { const b = e.getBoundingClientRect(); return { top: Math.round(b.top), left: Math.round(b.left), w: Math.round(b.width) }; }));
  const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  // 0.85.0: the "At a glance" row is gone from Home (Luke, 22 Dec)
  let s = await open(390, 844);
  ok('phone: no glance row on Home', !(await s.page.$('.glance')));
  ok('phone: no page-level sideways scroll', !(await overflowX(s.page)));
  ok('phone: no page errors', s.errors.length === 0, s.errors.join('|')); await s.ctx.close();
  // desktop sizes: two rows, no overflow, content scales
  for (const [w, h, min] of [[1100, 700, 800], [1440, 900, 1100], [1920, 1080, 1500], [2560, 1440, 1900]]) {
    s = await open(w, h);
    const shell = await s.page.evaluate(() => Math.round(document.querySelector('.shell').getBoundingClientRect().width));
    ok(`${w}px: content uses the window (${shell}px >= ${min}px)`, shell >= min, String(shell));
    ok(`${w}px: no sideways scroll`, !(await overflowX(s.page)));
    ok(`${w}px: no page errors`, s.errors.length === 0, s.errors.join('|')); await s.ctx.close();
  }
  await browser.close(); srv.close();
  const bad = results.filter((r) => !r[1]); results.forEach(([n, c, d]) => console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : d)); console.log(`${results.length - bad.length}/${results.length} passed`); process.exit(bad.length ? 1 : 0);
})();
