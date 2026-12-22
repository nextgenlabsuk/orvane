// 0.91.0 header: emblem + wordmark, Light/Dark pill, Search sheet, bell, avatar. One row, no clipping.   Run: node tests/header_search_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
async function boot(browser, base, width, extra = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 }, ...extra }); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ onboarded: true, name: 'Luke' }); DAYMATE.Modal.close('m-welcome'); window.location.hash = '#/home'; });
  await page.waitForSelector('#themeToggle'); await page.waitForTimeout(300);
  return { ctx, page, errors };
}
const fits = (page) => page.evaluate(() => {
  const row = document.querySelector('.topbar__row').getBoundingClientRect(), vw = document.documentElement.clientWidth;
  const els = ['.brand__mark', '.brand__word', '#themeToggle', '#searchBtn', '#bellBtn', '#avatarBtn'].map((s) => document.querySelector(s)).filter((e) => getComputedStyle(e).display !== 'none');
  const r = els.map((e) => e.getBoundingClientRect()); const w = document.querySelector('.brand__word');
  return { oneRow: r.every((b) => Math.abs((b.top + b.bottom) / 2 - (row.top + row.bottom) / 2) < 3), inside: r.every((b) => b.left >= 0 && b.right <= vw + 0.5),
    wordWhole: getComputedStyle(w).display === 'none' || w.scrollWidth <= w.clientWidth + 1, word: getComputedStyle(w).display !== 'none', noOverlap: r.slice(1).every((b, i) => b.left >= r[i].right - 0.5), pill: Math.round(r[2].width), h: Math.round(r[2].height) };
});
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  let { ctx, page, errors } = await boot(browser, base, 390);
  // Pill
  const st = () => page.evaluate(() => ({ theme: document.documentElement.dataset.theme, checked: [...document.querySelectorAll('#themeToggle [role=radio]')].map((b) => b.dataset.themePick + ':' + b.getAttribute('aria-checked')).join(','), on: document.getElementById('themeToggle').dataset.on }));
  ok('pill is a radiogroup with Light and Dark', await page.evaluate(() => document.getElementById('themeToggle').getAttribute('role') === 'radiogroup' && document.querySelectorAll('#themeToggle [role=radio]').length === 2));
  let s = await st(); ok('starts Dark (the default), Dark checked', s.theme === 'dark' && s.checked === 'light:false,dark:true', JSON.stringify(s));
  await page.click('[data-theme-pick=light]'); await page.waitForTimeout(100); s = await st();
  ok('tap Light: day mode, Light checked, thumb moves', s.theme === 'light' && s.checked === 'light:true,dark:false' && s.on === 'light', JSON.stringify(s));
  ok('… saved like the Settings control', await page.evaluate(() => localStorage.getItem('daymate:theme')) === 'light');
  await page.focus('[data-theme-pick=light]'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(100); s = await st();
  ok('arrow key switches to Dark and moves focus', s.theme === 'dark' && await page.evaluate(() => document.activeElement.dataset.themePick) === 'dark', JSON.stringify(s));
  const thumbX = await page.$eval('.tpill__thumb', (e) => getComputedStyle(e).transform);
  ok('thumb is shifted under Dark', /matrix\(1, 0, 0, 1, [1-9]/.test(thumbX), thumbX);
  // Layout at 390
  let f = await fits(page);
  ok(`390px: one row, nothing clipped or overlapping, full words (pill ${f.pill}x${f.h})`, f.oneRow && f.inside && f.wordWhole && f.noOverlap && f.pill >= 120 && f.h >= 36, JSON.stringify(f));
  ok('390px: pill shows its words', await page.$eval('.tpill__lbl', (e) => getComputedStyle(e).display !== 'none'));
  ok('emblem image loads', await page.$eval('.brand__mark', (i) => i.complete && i.naturalWidth >= 96));
  // Badge
  await page.evaluate(() => { const b = document.getElementById('bellBadge'); b.hidden = false; b.textContent = '3'; });
  ok('bell badge is rose (#E11D48) with white text', await page.$eval('#bellBadge', (e) => { const c = getComputedStyle(e); return c.backgroundColor === 'rgb(225, 29, 72)' && c.color === 'rgb(255, 255, 255)'; }));
  // Search
  await page.evaluate(() => { const { Store } = DAYMATE; Store.add('tasks', { title: 'Phone the dentist', date: DAYMATE.helpers.todayStr(), time: '', priority: 'normal' });
    Store.add('reminders', { kind: 'event', title: 'Musculoskeletal appointment', date: DAYMATE.helpers.addDays(DAYMATE.helpers.todayStr(), 5), time: '10:00', note: 'Leeds Community', category: 'general', repeat: 'none', important: false, done: false });
    Store.add('shopping', { name: 'Dental floss' }); });
  await page.click('#searchBtn'); await page.waitForSelector('#m-search.is-open'); await page.waitForTimeout(200);
  ok('Search opens with the box focused', await page.evaluate(() => document.activeElement && document.activeElement.id === 'srInput'));
  ok('search box is 16px (no iPhone zoom)', (await page.$eval('#srInput', (e) => getComputedStyle(e).fontSize)) === '16px');
  await page.fill('#srInput', 'dent'); await page.waitForTimeout(50);
  const groups = await page.$$eval('#srResults .sr-group', (g) => g.map((x) => x.getAttribute('aria-label') + ':' + [...x.querySelectorAll('strong')].map((s) => s.innerText).join('|')));
  ok('"dent" finds the task and the shopping item', groups.includes('Tasks:Phone the dentist') && groups.includes('Shopping:Dental floss'), JSON.stringify(groups));
  await page.fill('#srInput', 'leeds community'); await page.waitForTimeout(50);
  ok('notes are searched too (appointment found by its note)', /Musculoskeletal/.test(await page.$eval('#srResults', (e) => e.innerText)));
  await page.fill('#srInput', 'dark mode'); await page.waitForTimeout(50);
  ok('settings are searched ("dark mode" → Light and dark mode)', /Light and dark mode/.test(await page.$eval('#srResults', (e) => e.innerText)));
  await page.fill('#srInput', 'zzqq'); await page.waitForTimeout(50);
  ok('no results says so', /Nothing found/.test(await page.$eval('#srResults', (e) => e.innerText)));
  await page.fill('#srInput', 'muscul'); await page.waitForTimeout(50);
  await page.click('#srResults .sr-row'); await page.waitForSelector('#m-reminder.is-open', { timeout: 3000 }).catch(() => {});
  ok('tapping a result closes Search and opens the item', await page.evaluate(() => DAYMATE.Modal.isOpen('m-reminder') && !DAYMATE.Modal.isOpen('m-search') && document.getElementById('reminderForm') && /Musculoskeletal/.test(document.querySelector('#reminderForm [name=title], #reminderForm input').value)));
  ok('no page errors (390)', errors.length === 0, errors.join(' | '));
  await ctx.close();
  // Narrow + wide + Menu style + light mode
  for (const [w, menu, scheme] of [[375, false, 'light'], [320, false, 'dark'], [430, false, 'dark'], [390, true, 'light'], [375, true, 'dark']]) {
    ({ ctx, page, errors } = await boot(browser, base, w));
    await page.evaluate(([m, sc]) => { localStorage.setItem('daymate:theme', sc); document.documentElement.dataset.theme = sc; if (m) document.body.classList.add('nav-menu'); }, [menu, scheme]);
    await page.waitForTimeout(100); f = await fits(page);
    ok(`${w}px${menu ? ' + Menu button' : ''} (${scheme}): one row, nothing clipped or overlapping (pill ${f.pill}px, wordmark ${f.word ? 'shown' : 'hidden'})`, f.oneRow && f.inside && f.wordWhole && f.noOverlap, JSON.stringify(f));
    await ctx.close();
  }
  await browser.close(); server.close();
  const fl = results.filter((x) => !x).length; console.log(`\n${results.length - fl}/${results.length} passed`); process.exit(fl ? 1 : 0);
})();
