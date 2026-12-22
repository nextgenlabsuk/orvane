// 0.92.0 orb menu icons are visible in day and night mode (contrast of icon colour vs button).   Run: node tests/orb_icons_light_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const lum = (rgb) => { const [r, g, b] = rgb.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  for (const mode of ['light', 'dark']) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: mode, isMobile: true, hasTouch: true }); const page = await ctx.newPage(); const errors = [];
    await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
    page.on('pageerror', (e) => errors.push(e.message));
    await ctx.addInitScript((m) => { localStorage.setItem('daymate:theme', m); }, mode);
    await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
    await page.evaluate(() => { DAYMATE.Store.setSettings({ onboarded: true, name: 'Luke' }); DAYMATE.Modal.close('m-welcome'); window.location.hash = '#/home'; });
    await page.waitForTimeout(400); await page.click('.orb__btn'); await page.waitForTimeout(600);
    // Plain buttons (not Add, not the current page): icon colour against the button's own colour, composited on the scrim's rough colour
    const pairs = await page.$$eval('.orb__item:not(.orb__item--add):not([aria-current="page"])', (els) => els.map((e) => {
      const c = getComputedStyle(e); const p = (s) => (s.match(/[\d.]+/g) || []).map(Number);
      const bg = p(c.backgroundColor), fg = p(getComputedStyle(e.querySelector('svg')).color);
      const under = document.documentElement.dataset.theme === 'light' ? [150, 155, 160] : [10, 12, 14];   // the blurred page behind
      const a = bg.length > 3 ? bg[3] : 1; const mix = [0, 1, 2].map((i) => Math.round(bg[i] * a + under[i] * (1 - a)));
      return { label: e.innerText.trim(), bg: mix, fg: fg.slice(0, 3) };
    }));
    const worst = pairs.map((x) => ({ ...x, r: ratio(x.bg, x.fg) })).sort((a, b) => a.r - b.r)[0];
    ok(`${mode}: every menu icon stands out from its button (worst ${worst.label} ${worst.r.toFixed(1)}:1, need 3:1)`, pairs.length === 5 && worst.r >= 3, JSON.stringify(pairs));
    ok(`${mode}: no page errors`, errors.length === 0, errors.join(' | '));
    await ctx.close();
  }
  await browser.close(); server.close();
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})();
