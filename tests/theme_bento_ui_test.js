// 0.71.0 Hairline Bento theme: pick it, it sticks after reload, matte surfaces with no blur/glow/shadow, light + dark. Run: node tests/theme_bento_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
async function open(browser, base, theme) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true }); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication|open-meteo|postcodes/, (r) => r.abort());
  await ctx.addInitScript((t) => { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false })); localStorage.setItem('daymate:theme', t); }, theme);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ onboarded: true, name: 'Luke' }); DAYMATE.Modal.close('m-welcome'); });
  return { ctx, page, errors };
}
const css = (page, sel, props) => page.evaluate(([sel, props]) => { const e = document.querySelector(sel); if (!e) return null; const s = getComputedStyle(e); return Object.fromEntries(props.map((p) => [p, s.getPropertyValue(p)])); }, [sel, props]);
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  let { ctx, page, errors } = await open(browser, base, 'dark');
  await page.evaluate(() => { location.hash = '#/more/appearance'; }); await page.waitForTimeout(500);
  ok('Hairline Bento is in the theme picker, in the Hive collection, free', !!(await page.$('#palGroup-hive ~ ul [data-action="look-palette"][data-id="bento"], [data-action="look-palette"][data-id="bento"]')) && !(await page.$('[data-id="bento"].is-locked')));
  await page.click('[data-action="look-palette"][data-id="bento"]'); await page.waitForTimeout(300);
  ok('tapping it previews Hairline Bento with Apply (free, no Premium button)', await page.evaluate(() => document.documentElement.dataset.palette === 'bento') && !!(await page.$('#lookPreviewBar [data-action="look-apply"]')));
  await page.click('#lookPreviewBar [data-action="look-apply"]'); await page.waitForTimeout(300);
  ok('the choice is saved in personalisation', await page.evaluate(() => (DAYMATE.Store.state.settings.personalisation || {}).palette === 'bento'));
  await page.reload(); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(400);
  ok('still Hairline Bento after a reload', await page.evaluate(() => document.documentElement.dataset.palette === 'bento'));
  await page.evaluate(() => { const d = DAYMATE.helpers.todayStr(); DAYMATE.Store.add('tasks', { title: 'Wrap presents', priority: 'medium', category: 'family', repeat: '', date: d, time: '', completed: false, completedOn: '', completedAt: '' }); location.hash = '#/home'; }); await page.waitForTimeout(600);
  const card = await css(page, '#homeWidgets .card', ['background-color', 'background-image', 'box-shadow', 'border-top-color', 'border-radius']);
  ok('cards are opaque #1B1614 with no gradient or shadow', card && card['background-color'] === 'rgb(27, 22, 20)' && card['box-shadow'] === 'none' && /none|linear-gradient\(rgb\(27, 22, 20\)/.test(card['background-image']), JSON.stringify(card));
  ok('cards have a brighter top rim and 16px corners', card['border-top-color'] === 'rgba(255, 255, 255, 0.16)' && card['border-radius'] === '16px', JSON.stringify(card));
  const page_ = await css(page, 'body', ['background-color', 'background-image']);
  ok('canvas is #120F0E', page_['background-color'] === 'rgb(18, 15, 14)' || /rgb\(18, 15, 14\)/.test(page_['background-image']), JSON.stringify(page_));
  const blur = await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => { const s = getComputedStyle(e); return (s.backdropFilter && s.backdropFilter !== 'none') || (s.webkitBackdropFilter && s.webkitBackdropFilter !== 'none'); }).length);
  ok('nothing uses backdrop blur', blur === 0, String(blur));
  const hero = await css(page, '.overview', ['background-color', 'border-top-color', 'border-left-color', 'color']);
  ok('hero: matte card with a gold hairline', hero['background-color'] === 'rgb(27, 22, 20)' && hero['border-left-color'] === 'rgba(255, 201, 92, 0.35)' && hero.color === 'rgb(245, 242, 240)', JSON.stringify(hero));
  ok('hero date badge is solid gold', (await css(page, '.datebadge', ['background-color']))['background-color'] === 'rgb(255, 201, 92)');
  ok('progress ring is gold, no glow', await page.evaluate(() => { const s = getComputedStyle(document.querySelector('.ring__bar')); return s.stroke === 'rgb(255, 201, 92)' && s.filter === 'none'; }));
  const tile = await page.evaluate(() => { const t = [...document.querySelectorAll('.gtile')].find((x) => x.getBoundingClientRect().width > 0), li = t && t.closest('.glance__li'); if (!t) return null; const a = t.getBoundingClientRect(), b = li.getBoundingClientRect(); return { bg: getComputedStyle(t).backgroundColor, inset: [a.left - b.left, b.right - a.right, a.top - b.top, b.bottom - a.bottom].map((n) => Math.round(n)) }; });
  ok('glance hexagons: opaque, with a 1px hairline rim all round', tile && tile.bg === 'rgb(27, 22, 20)' && tile.inset.every((n) => n === 1), JSON.stringify(tile));
  ok('no sideways scroll, no errors (dark)', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && errors.length === 0, errors.join(' | '));
  await ctx.close();

  ({ ctx, page, errors } = await open(browser, base, 'light'));
  await page.evaluate(() => { DAYMATE.Store.setSettings({ personalisation: { palette: 'bento' } }); location.hash = '#/home'; }); await page.waitForTimeout(600);
  const lc = await css(page, '#homeWidgets .card', ['background-color', 'box-shadow']);
  ok('light: white matte cards, no shadow', lc['background-color'] === 'rgb(255, 255, 255)' && lc['box-shadow'] === 'none', JSON.stringify(lc));
  const lh = await css(page, '.overview h2', ['color']);
  ok('light: hero headline is dark text on the light card', lh && lh.color === 'rgb(27, 22, 20)', JSON.stringify(lh));
  ok('no sideways scroll, no errors (light)', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && errors.length === 0, errors.join(' | '));
  // switching back restores the glass look
  await page.evaluate(() => DAYMATE.Store.setSettings({ personalisation: { palette: 'default' } })); await page.waitForTimeout(400);
  ok('switching back to Classic Golden Hive brings the glass look back', await page.evaluate(() => document.documentElement.dataset.palette !== 'bento' && getComputedStyle(document.querySelector('.nav')).backdropFilter !== 'none'));
  await ctx.close(); await browser.close(); server.close();
  const f = results.filter((r) => !r).length; console.log(`theme_bento_ui: ${results.length - f} passed, ${f} failed`); process.exit(f ? 1 : 0);
})();
