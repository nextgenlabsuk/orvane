// 0.90.0 Upcoming on Home: this week only (rest behind "Later"), smaller rows, and who added shared items.   Run: node tests/upcoming_week_ui_test.js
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
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => {
    const { Store, Account, helpers: h } = DAYMATE; Store.setSettings({ onboarded: true, name: 'Luke' }); DAYMATE.Modal.close('m-welcome');
    const now = new Date().toISOString(); const C = 'c1'; const t = h.todayStr(); const d = (n) => h.addDays(t, n);
    const R = (id, title, date, kind, extra = {}) => ({ col: 'reminders', id, item: { id, kind, title, date, time: '10:00', note: '', category: 'general', repeat: 'none', important: false, done: false,
      location: kind === 'event' ? '1 Long Street, Leeds' : '', organisation: '', building: '', phone: '', parking: '', createdAt: now, updatedAt: now, ...extra } });
    Store.applyRemote([
      R('r1', 'Phones', d(0), 'bill'), R('r2', 'Amazon prime', d(3), 'bill'), R('r3', 'Water', d(6), 'bill'),
      R('r4', 'Musculoskeletal appointment', d(5), 'event', { circleId: C, ownerId: 'p' }),
      R('r5', 'Cabot financial', d(7), 'bill'), R('r6', 'Council tax', d(40), 'bill', { circleId: C, ownerId: 'me' }),
      R('r7', 'Overdue thing', d(-2), 'reminder'),
    ]);
    Account.set({ circle: { id: C, members: [{ id: 'me', name: 'Luke', me: true }, { id: 'p', name: 'Sonya', me: false }], inviteExpiresAt: '' } });
    window.location.hash = '#/home';
  });
  await page.waitForSelector('#upcomingList .up');
  const titles = () => page.$$eval('#upcomingList .up .up__title', (e) => e.map((x) => x.innerText.trim()));
  let tt = await titles();
  ok('shows overdue + today + next 6 days, all of them', JSON.stringify(tt) === JSON.stringify(['Overdue thing', 'Phones', 'Amazon prime', 'Musculoskeletal appointment', 'Water']), JSON.stringify(tt));
  const more = await page.$eval('[data-action=toggle-upcoming]', (b) => b.innerText.trim()).catch(() => '');
  ok('"Later · 2 more" for the rest', more === 'Later · 2 more', more);
  const row = await page.$eval('#upcomingList .up[data-id=r4]', (li) => ({ meta: li.querySelector('.up__meta').innerText, who: (li.querySelector('.up__who') || {}).textContent || '', label: (li.querySelector('.up__who') || { getAttribute: () => '' }).getAttribute('aria-label'), loc: !!li.querySelector('.loc') }));
  ok('Sonya\'s appointment says "Sonya added"', /Sonya added/.test(row.meta), row.meta);
  ok('… with her initial on the icon, labelled for VoiceOver', row.who === 'S' && row.label === 'Added by Sonya', JSON.stringify(row));
  ok('… an appointment later in the week keeps its row small (no address row)', row.loc === false);
  ok('my own items show no "added"', (await page.$$eval('#upcomingList .up__who', (e) => e.length)) === 1);
  const hgt = await page.$eval('#upcomingList .up[data-id=r2]', (e) => e.getBoundingClientRect().height);
  ok(`a row is small (${Math.round(hgt)}px, was about 64)`, hgt <= 54, String(hgt));
  await page.click('[data-action=toggle-upcoming]'); tt = await titles();
  ok('Later shows everything', tt.length === 7 && tt.includes('Council tax') && tt.includes('Cabot financial'), JSON.stringify(tt));
  ok('… and the button says "Just this week"', (await page.$eval('[data-action=toggle-upcoming]', (b) => b.innerText.trim())) === 'Just this week');
  ok('my shared bill does not say anyone else added it', !/added/.test(await page.$eval('#upcomingList .up[data-id=r6] .up__meta', (e) => e.innerText)));
  // Empty week, things later
  await page.evaluate(() => { const { Store } = DAYMATE; ['r1', 'r2', 'r3', 'r4', 'r7'].forEach((id) => Store.remove('reminders', id)); });
  await page.click('[data-action=toggle-upcoming]').catch(() => {});
  await page.waitForTimeout(150);
  const none = await page.$eval('#upcomingList', (e) => e.innerText);
  ok('nothing this week: says so and still offers Later', /Nothing due this week/.test(none) && /Later · 2 more/.test(none), none);
  // The shared dot elsewhere now carries the partner's initial
  await page.evaluate(() => { DAYMATE.Store.applyRemote([{ col: 'shopping', id: 'sh2', item: { id: 'sh2', name: 'Bread', quantity: '', category: 'bakery', checked: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), circleId: 'c1', ownerId: 'p' } }]); });
  await page.evaluate(() => document.querySelector('[data-action=open-shopping]').click()); await page.waitForSelector('.shop__item .shared-dot--theirs');
  ok('shopping: Sonya\'s item shows "S" in its marker', (await page.$eval('.shop__item .shared-dot--theirs', (e) => e.dataset.i + '|' + getComputedStyle(e, '::after').content)) === 'S|"S"');
  ok('no page errors', errors.length === 0, errors.join(' | '));
  
  await browser.close(); server.close();
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})();
