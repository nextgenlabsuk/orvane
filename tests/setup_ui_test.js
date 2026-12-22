// 0.94.0 first-run setup: welcome → look, Home, navigation, reminders, privacy, partner + payday → done; Settings › Run setup again.   Run: node tests/setup_ui_test.js   (SHOTS=/dir saves screenshots)
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const SHOTS = process.env.SHOTS || '';
(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: 'dark' });
  await ctx.addInitScript(() => { try { localStorage.setItem('hivora:setupInTests', '1'); } catch (_) {} });
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message));
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/setup-${n}.png` }); };
  const step = () => page.$eval('#setup', (e) => e.dataset.step);
  const next = async () => { await page.click('#setup [data-su="next"]'); await page.waitForTimeout(120); };
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE);
  await page.waitForSelector('#m-welcome.is-open', { timeout: 15000 });
  await page.fill('#welcomeName', 'Luke'); await page.click('#welcomeForm button[type=submit]');
  await page.waitForSelector('#setup', { timeout: 3000 }).catch(() => {});
  ok('Get started opens setup at the Look step', (await page.$('#setup')) && await step() === 'look'); await page.waitForTimeout(500);
  ok('… as a labelled dialog with "Step 1 of 6", focus on the title', await page.evaluate(() => { const s = document.getElementById('setup'); return s.getAttribute('role') === 'dialog' && s.getAttribute('aria-modal') === 'true' && /Step 1 of 6/i.test(s.innerText) && document.activeElement.id === 'suTitle'; }));
  ok('name was saved', await page.evaluate(() => DAYMATE.Store.state.settings.name === 'Luke'));
  ok('no analytics banner on top of setup', !(await page.$('#consentBanner')));
  // Look
  await page.click('#setup [data-su="mode"][data-v="light"]'); await page.waitForTimeout(150);
  ok('Light: the app (and setup) switch to day mode now', await page.evaluate(() => document.documentElement.dataset.theme) === 'light');
  await page.click('#setup [data-su="palette"][data-v="forestsage"]'); await page.waitForTimeout(150);
  ok('colour: Forest & Sage applied and saved', await page.evaluate(() => document.documentElement.dataset.palette === 'forestsage' && DAYMATE.Store.state.settings.personalisation.palette === 'forestsage'));
  ok('… the picked colour is marked (aria-checked)', await page.$eval('#setup [data-su="palette"][data-v="forestsage"]', (b) => b.getAttribute('aria-checked') === 'true'));
  await page.click('#setup [data-su="text"][data-v="l"]'); await page.waitForTimeout(100);
  ok('text size: Larger saved for this device', await page.evaluate(() => JSON.parse(localStorage.getItem('daymate:display') || '{}').text === 'l'));
  await shot('1-look'); await next();
  // Home
  ok('step 2 is Home, 4 layouts, none picked', await step() === 'home' && (await page.$$('#setup [data-su="home"]')).length === 4 && !(await page.$('#setup [data-su="home"].is-on')));
  await page.click('#setup [data-su="home"][data-v="minimal"]'); await page.waitForTimeout(200);
  ok('Just the essentials: Home layout set without a confirm box', await page.evaluate(() => { const l = DAYMATE.Store.state.settings.personalisation.homeLayout || DAYMATE.Store.state.settings.personalisation.layout; return !document.querySelector('#m-confirm.is-open') && !!l && JSON.stringify(l).includes('upcoming'); }));
  await shot('2-home'); await next();
  // Navigation
  ok('step 3 is navigation with Orb picked', await step() === 'nav' && await page.$eval('#setup [data-su="nav"][data-v="orb"]', (b) => b.getAttribute('aria-checked') === 'true'));
  await page.click('#setup [data-su="nav"][data-v="menu"]'); await page.waitForTimeout(200);
  ok('Menu: saved and the ☰ style is on', await page.evaluate(() => DAYMATE.Store.state.settings.personalisation.nav === 'menu' && document.body.classList.contains('nav-menu')));
  await page.click('#setup [data-su="back"]'); await page.waitForTimeout(100);
  ok('Back goes to the previous step and keeps the pick', await step() === 'home' && await page.$eval('#setup [data-su="home"][data-v="minimal"]', (b) => b.classList.contains('is-on')));
  await next(); await next();
  // Reminders
  ok('step 4 is reminders', await step() === 'remind');
  await page.check('#setup [data-su="morning"]'); await page.selectOption('#setup [data-su="lead"]', '15'); await page.waitForTimeout(100);
  ok('morning summary on and "15 min before" saved', await page.evaluate(() => { const n = DAYMATE.Store.state.settings.notify; return n.morningSummary === true && JSON.stringify(n.leadMinutes) === '[15]'; }));
  await page.click('#setup [data-su="push"]'); await page.waitForTimeout(600);
  const msg = await page.$eval('#setup .su-main', (e) => e.innerText);
  ok('turning on notifications without an account explains what to do (no crash)', /Sign in first|didn’t work|blocked|stay off|Home Screen/.test(msg), msg.slice(0, 200));
  await shot('4-remind'); await next();
  // Privacy
  ok('step 5 is privacy with neither choice picked and Next disabled', await step() === 'privacy' && !(await page.$('#setup [data-su="analytics"].is-on')) && await page.$eval('#setup [data-su="next"]', (b) => b.disabled));
  await page.click('#setup [data-su="analytics"][data-v="no"]'); await page.waitForTimeout(100);
  ok('No thanks: saved, nothing from Google loaded, Next enabled', await page.evaluate(() => JSON.parse(localStorage.getItem('daymate:consent')).analytics === false && !document.querySelector('script[src*="googletagmanager"]')) && !(await page.$eval('#setup [data-su="next"]', (b) => b.disabled)));
  await shot('5-privacy'); await next();
  // Together
  ok('step 6 is partner + payday', await step() === 'together');
  await page.selectOption('#setup [data-su="pay"]', '15'); await page.waitForTimeout(100);
  ok('payday 15th saved for Money', await page.evaluate(() => Number(DAYMATE.Store.state.settings.personalisation.payDay) === 15));
  await shot('6-together'); await next();
  // Done
  const sum = await page.$eval('#setup', (e) => e.innerText);
  ok('done: summary lists what was set', await step() === 'done' && /You’re all set, Luke/.test(sum) && /Light · Forest & Sage/.test(sum) && /Home: Just the essentials/.test(sum) && /Menu navigation/.test(sum) && /summary at 08:00/.test(sum) && /Anonymous usage: off/.test(sum) && /Payday: the 15th/.test(sum), sum);
  await shot('7-done');
  await page.click('#setup [data-su="close"]'); await page.waitForTimeout(300);
  ok('Open Hivora closes setup, page scrolls again, onboarded', !(await page.$('#setup')) && await page.evaluate(() => !document.documentElement.classList.contains('su-open') && DAYMATE.Store.state.settings.onboarded === true));
  // Settings › Help › Run setup again, then Skip
  await page.evaluate(() => { window.location.hash = '#/more/help'; }); await page.waitForTimeout(700);
  await page.click('[data-action="setup-open"]'); await page.waitForSelector('#setup');
  ok('Run setup again opens it at Look, showing current choices', await step() === 'look' && await page.$eval('#setup [data-su="palette"][data-v="forestsage"]', (b) => b.classList.contains('is-on')));
  await page.click('#setup [data-su="finish"]'); await page.waitForTimeout(100);
  ok('Skip jumps to the summary', await step() === 'done');
  await page.click('#setup [data-su="close"]'); await page.waitForTimeout(200);
  ok('no page errors', errors.length === 0, errors.join(' | '));
  // A test browser without the opt-in doesn't get setup after the welcome (so other tests aren't covered)
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 844 } }); await ctx2.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  const p2 = await ctx2.newPage(); await p2.goto(base); await p2.waitForFunction(() => window.DAYMATE); await p2.waitForSelector('#m-welcome.is-open', { timeout: 15000 });
  await p2.fill('#welcomeName', 'Alex'); await p2.click('#welcomeForm button[type=submit]'); await p2.waitForTimeout(800);
  ok('automated browsers without the opt-in: welcome only, as before', !(await p2.$('#setup')));
  await browser.close(); server.close();
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})();
