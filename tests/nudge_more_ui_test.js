// 0.98.0 Send to partner from more places: Planner rows (pill in the Call / Details strip), the task sheet, task rows, chores,
// the notification list; task and chore presets; Sonya's cards. Fake backend (tests/fake_supabase.js).   Run: node tests/nudge_more_ui_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };
const SHOTS = process.env.SHOTS;
const L = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', S = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message));
  await ctx.addInitScript(() => { try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false, at: '2026-12-01T00:00:00Z', v: 1 })); } catch (_) {} });   // no analytics banner over the buttons
  const wait = (ms) => page.waitForTimeout(ms);
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/nudge-more-${n}.png` }); };
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
  await page.evaluate(async ({ L, S }) => {
    const DM = window.DAYMATE; const { Store, storage, Account } = DM; const { createSync } = await import('./js/sync.js'); const { session } = await import('./js/session.js');
    const be = window.makeFakeBackend(); window.__be = be; be.eventsBills = true;
    be.seedUser(L, 'free'); be.seedUser(S, 'free');
    be.settings.profiles.find((p) => p.id === L).display_name = 'Luke'; be.settings.profiles.find((p) => p.id === S).display_name = 'Sonya Haycock';
    await Store.useAdapter(storage.localAdapter(storage.userCacheKey(L) + ':ui')); Store.setTracking(true);
    window.__as = async (uid, email) => { session.client = be.client(uid); session.user = { id: uid }; Account.user = { id: uid, email };
      session.sync = createSync({ client: session.client, user: { id: uid }, DM }); await session.sync.sync(); window.dispatchEvent(new Event('hivora:nudge-refresh')); await new Promise((r) => setTimeout(r, 250)); };
    await window.__as(L, 'luke@example.com');
    Store.setSettings({ onboarded: true, name: 'Luke' }); DM.Modal.close('m-welcome');
    Store.add('shopping', { name: 'Cranberry sauce', quantity: '', category: 'other', checked: false });
    Store.add('shopping', { name: 'Milk', quantity: '', category: 'dairy', checked: false });
    window.location.hash = '#/household/shopping';
  }, { L, S });

  await page.evaluate(async ({ L, S }) => { const be = window.__be; be.circles.members.push({ cid: 'c1', uid: L }, { cid: 'c1', uid: S }); await window.__as(L, 'luke@example.com'); }, { L, S });
  const ids = await page.evaluate(() => { const { Store, helpers } = DAYMATE; const d = helpers.todayStr();
    const ev = Store.add('reminders', { kind: 'event', title: 'Physio appointment', date: d, time: '', note: '', category: 'personal', repeat: '', important: false, done: false, location: 'Beestonhill health centre', phone: '0113 000 0000', organisation: 'Leeds Community MSK' });
    const rm = Store.add('reminders', { kind: 'reminder', title: 'Ring the school', date: d, time: '15:00', note: '', category: 'family', repeat: '', important: false, done: false });
    const bill = Store.add('reminders', { kind: 'bill', title: 'Amazon prime', date: d, time: '', note: '', category: 'bills', repeat: 'monthly', important: false, done: false });
    const tk = Store.add('tasks', { title: 'Book the MOT', date: d, time: '', priority: 'normal' });
    const ch = Store.add('household', { kind: 'chore', title: 'Bins out', text: '', every: 'weekly', due: d, lastDone: '', done: false });
    window.location.hash = '#/planner'; return { ev: ev.id, rm: rm.id, bill: bill.id, tk: tk.id, ch: ch.id }; });
  await wait(900);
  const pl = await page.evaluate((ids) => { const row = (id) => document.querySelector(`.pl-row[data-id="${id}"]`); const pill = (id) => { const r = row(id); const b = r && r.querySelector('.nudge-pillbtn'); return b ? { text: b.innerText.trim(), inStrip: !!b.closest('.appt-actions:not(.nudge-acts)'), label: b.getAttribute('aria-label') } : null; };
    return { ev: pill(ids.ev), rm: pill(ids.rm), tk: pill(ids.tk), bill: pill(ids.bill), call: !!(row(ids.ev) && row(ids.ev).querySelector('.appt-actions a[href^="tel:"]')) }; }, ids);
  ok('Planner: the appointment has a "Sonya" button in its Call / Details strip', pl.ev && pl.ev.text === 'Sonya' && pl.ev.inStrip && pl.call && pl.ev.label === 'Send Physio appointment to Sonya', JSON.stringify(pl));
  ok('Planner: a reminder and a task get one too (own row)', pl.rm && !pl.rm.inStrip && pl.tk && pl.tk.label === 'Send Book the MOT to Sonya', JSON.stringify(pl));
  ok('Planner: bills don’t', pl.bill === null, JSON.stringify(pl.bill));
  await shot('1-planner');
  await page.click(`.pl-row[data-id="${ids.ev}"] .nudge-pillbtn`); await page.waitForSelector('#m-nudge.is-open'); await wait(100);
  ok('Planner button opens the appointment sheet (Don’t forget …)', await page.evaluate(() => /Physio appointment/.test(document.getElementById('nudgeItem').innerText) && document.querySelector('#nudgePresets .nudge-pill').innerText === 'Don’t forget'));
  await page.click('#nudgeSend'); await wait(700);
  ok('after sending, the Planner button says "Asked Sonya · just now"', /Asked Sonya · just now/.test(await page.$eval(`.pl-row[data-id="${ids.ev}"] .nudge-pillbtn`, (b) => b.innerText).catch(() => '')));
  // Task sheet
  await page.evaluate((id) => DAYMATE.views.openTaskSheet(id), ids.tk); await page.waitForSelector('#m-task.is-open'); await wait(150);
  ok('task sheet: "Send to Sonya" button', await page.$eval('#taskNudge', (b) => !b.hidden && /Send to Sonya/.test(b.innerText)));
  await page.click('#taskNudge'); await page.waitForSelector('#m-nudge.is-open'); await wait(150);
  const tsh = await page.evaluate(() => ({ pills: [...document.querySelectorAll('#nudgePresets .nudge-pill')].map((p) => p.innerText + ':' + p.getAttribute('aria-checked')), share: !document.getElementById('nudgeShareRow').hidden, item: document.getElementById('nudgeItem').innerText }));
  ok('task sheet: 4 task messages, "Can you do this one?" picked, no calendar switch', tsh.pills.join('|') === 'Can you do this one?:true|Don’t forget:false|Can you help me with this?:false|Just so you know:false' && !tsh.share && /Book the MOT/.test(tsh.item), JSON.stringify(tsh));
  await page.click('#nudgePresets [data-msg="help"]'); await page.click('#nudgeSend'); await wait(600);
  ok('task nudge saved with "help"', await page.evaluate(() => window.__be.nudges.some((n) => n.kind === 'task' && n.msg === 'help' && n.item_title === 'Book the MOT')));
  // Chores
  await page.evaluate(() => { window.location.hash = '#/household/chores'; }); await wait(800);
  const chb = await page.$eval(`.hh-row[data-id="${ids.ch}"] .nudge-btn`, (b) => b.getAttribute('aria-label')).catch(() => '');
  ok('Chores: a send button on the chore', chb === 'Send Bins out to Sonya', chb);
  await shot('2-chores');
  await page.click(`.hh-row[data-id="${ids.ch}"] .nudge-btn`); await page.waitForSelector('#m-nudge.is-open'); await wait(100);
  ok('chore sheet: Can you do this one? · It’s your turn · I’ve done it', (await page.$$eval('#nudgePresets .nudge-pill', (p) => p.map((x) => x.innerText).join('|'))) === 'Can you do this one?|It’s your turn|I’ve done it');
  await page.click('#nudgePresets [data-msg="turn"]'); await page.click('#nudgeSend'); await wait(600);
  ok('chore nudge saved; the chore button shows it was sent', await page.evaluate(() => window.__be.nudges.some((n) => n.kind === 'chore' && n.msg === 'turn')) && await page.$eval(`.hh-row[data-id="${ids.ch}"] .nudge-btn.is-sent`, () => true).catch(() => false));
  // Notification list
  await page.evaluate((id) => { DAYMATE.Store.add('notifications', { type: 'reminder', title: 'Ring the school', body: 'Due in 15 min', sourceType: 'reminder', sourceId: id, dedupeKey: 'reminder:' + id + ':L15:x', readAt: '', dismissedAt: '' }); window.location.hash = '#/notifications'; }, ids.rm); await wait(700);
  const nb = await page.$eval(`#view-notifications .note .nudge-btn[data-id="${ids.rm}"]`, (b) => b.getAttribute('aria-label')).catch(() => '');
  ok('Notifications: the reminder’s box has a send button', nb === 'Send Ring the school to Sonya', nb);
  await shot('3-notifications');
  await page.click(`#view-notifications .note .nudge-btn[data-id="${ids.rm}"]`); await page.waitForSelector('#m-nudge.is-open'); await wait(400);
  const nit = await page.evaluate(() => ({ t: document.getElementById('nudgeItem').innerText, open: DAYMATE.Modal.isOpen('m-nudge'), top: DAYMATE.Modal.top && DAYMATE.Modal.top() }));
  ok('… it opens the sheet for that reminder', /Ring the school/.test(nit.t) && nit.open, JSON.stringify(nit));
  await page.evaluate(() => DAYMATE.Modal.close('m-nudge')); await wait(300);
  // Sonya sees task and chore cards with the right icons and answers
  await page.evaluate(async ({ S }) => { await window.__as(S, 'sonya@example.com'); window.location.hash = '#/home'; }, { S }); await wait(500);
  const cards = await page.$$eval('#nudgeInbox .nudge-card', (c) => c.map((x) => ({ msg: x.querySelector('.nudge-card__msg').innerText, ic: x.querySelector('.nudge-item__ic').className, btns: [...x.querySelectorAll('.nudge-card__btns .btn')].map((b) => b.innerText.trim()).join('|') })));
  const ch = cards.find((c) => c.msg === 'It’s your turn'), tk = cards.find((c) => c.msg === 'Can you help me with this?');
  ok('Sonya: chore card "It’s your turn" with the chore icon and 3 answers', ch && /--chore/.test(ch.ic) && ch.btns === 'On it|Got it already|Can’t today', JSON.stringify(cards));
  ok('Sonya: task card "Can you help me with this?" with the task icon', tk && /--task/.test(tk.ic), JSON.stringify(cards));
  await shot('4-sonya');
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})();
