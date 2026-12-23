// 0.97.0 Send to partner (claude/send-to-partner-spec.md): send buttons, the sheet, the Home card and answers, driven
// in the real app against the in-memory backend (tests/fake_supabase.js).   Run: node tests/nudge_ui_test.js   (SHOTS=/dir saves screenshots)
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
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/nudge-${n}.png` }); };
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
  await wait(400); await page.evaluate(() => { window.location.hash = '#/home'; }); await wait(200); await page.evaluate(() => { window.location.hash = '#/household/shopping'; });
  await page.waitForSelector('.shop__item', { timeout: 8000 }).catch(() => {}); await wait(300);
  const np = await page.evaluate(() => ({ btns: document.querySelectorAll('.shop__item .nudge-btn').length, items: document.querySelectorAll('.shop__item').length }));
  ok('no partner: no send buttons on the shopping list', np.btns === 0 && np.items >= 2, JSON.stringify(np));

  // Sonya joins
  await page.evaluate(async ({ L, S }) => { const be = window.__be; be.circles.members.push({ cid: 'c1', uid: L }, { cid: 'c1', uid: S }); await window.__as(L, 'luke@example.com'); window.location.hash = '#/home'; await new Promise((r) => setTimeout(r, 60)); window.location.hash = '#/household/shopping'; }, { L, S });
  await wait(500);
  const btns = await page.$$eval('.shop__item .nudge-btn', (b) => b.map((x) => x.getAttribute('aria-label')));
  ok('with a partner: a send button on each unticked item, labelled for VoiceOver', btns.length === 2 && btns.includes('Send Cranberry sauce to Sonya'), JSON.stringify(btns));
  ok('… it sits just before the bin', await page.$eval('.shop__item .nudge-btn', (b) => b.nextElementSibling && b.nextElementSibling.dataset.action === 'delete-shop'));

  // Send sheet
  await page.click('.shop__item .nudge-btn[aria-label="Send Cranberry sauce to Sonya"]'); await page.waitForSelector('#m-nudge.is-open');
  const sh = await page.evaluate(() => ({ title: document.getElementById('nudgeTitle').innerText, item: document.getElementById('nudgeItem').innerText, pills: [...document.querySelectorAll('#nudgePresets .nudge-pill')].map((p) => p.innerText + ':' + p.getAttribute('aria-checked')),
    share: !document.getElementById('nudgeShareRow').hidden, btn: document.getElementById('nudgeSend').innerText, small: document.getElementById('nudgeSmall').innerText, ph: document.getElementById('nudgeNote').placeholder }));
  ok('sheet: "Send to Sonya" with the item card', sh.title === 'Send to Sonya' && /Cranberry sauce/.test(sh.item) && /On your shared shopping list/.test(sh.item), JSON.stringify(sh));
  ok('sheet: the 4 shopping messages, "Can you grab this?" picked', sh.pills.length === 4 && sh.pills[0] === 'Can you grab this?:true' && sh.pills.slice(1).every((p) => p.endsWith(':false')), JSON.stringify(sh.pills));
  ok('sheet: no calendar switch for shopping; note placeholder; Send button; small print', !sh.share && /Ocean Spray/.test(sh.ph) && /Send to Sonya/.test(sh.btn) && /On it or Got it/.test(sh.small), JSON.stringify(sh));
  await page.click('#nudgePresets [data-msg="out"]'); await page.click('#nudgePresets [data-msg="grab"]');
  ok('sheet: picking a message moves the selection', await page.$eval('#nudgePresets [data-msg="grab"]', (b) => b.getAttribute('aria-checked') === 'true') && await page.$eval('#nudgePresets [data-msg="out"]', (b) => b.getAttribute('aria-checked') === 'false'));
  await page.fill('#nudgeNote', '  the   Ocean Spray one ');
  await shot('1-sheet');
  await page.click('#nudgeSend'); await wait(500);
  const sent = await page.evaluate(() => ({ n: window.__be.nudges.map((x) => [x.kind, x.item_title, x.msg, x.note, x.to_user]), pushes: window.__be.pushes.map((p) => p.fn + ':' + (p.body && p.body.id)), open: DAYMATE.Modal.isOpen('m-nudge') }));
  ok('Send: saved for Sonya with message and tidied note', sent.n.length === 1 && sent.n[0].join('|') === `shopping|Cranberry sauce|grab|the Ocean Spray one|${S}`, JSON.stringify(sent));
  ok('Send: asks the server to push it, and closes the sheet', sent.pushes.length === 1 && /^send-nudge:nnnn/.test(sent.pushes[0]) && !sent.open, JSON.stringify(sent));
  const line = await page.$eval('.shop__item .nudge-line', (e) => e.innerText).catch(() => '');
  ok('the item now says "Asked Sonya · just now"', line === 'Asked Sonya · just now', line);
  ok('… and its send button is marked sent', await page.$eval('.shop__item .nudge-btn.is-sent', (b) => /Cranberry/.test(b.getAttribute('aria-label'))).catch(() => false));
  await shot('2-asked');

  // An appointment: Send button in the edit sheet, calendar switch shares it
  const rid = await page.evaluate(() => { const { Store, helpers } = DAYMATE; const r = Store.add('reminders', { kind: 'event', title: 'Nativity play', date: helpers.todayStr(), time: '14:00', note: '', category: 'family', repeat: '', important: false, done: false, location: 'Hunslet Carr Primary' }); DAYMATE.views.openReminderSheet(r.id); return r.id; });
  await page.waitForSelector('#m-reminder.is-open'); await wait(150);
  ok('edit sheet: "Send to Sonya" button for an appointment', await page.$eval('#reminderNudge', (b) => !b.hidden && /Send to Sonya/.test(b.innerText)));
  await page.click('#reminderNudge'); await page.waitForSelector('#m-nudge.is-open'); await wait(100);
  const sh2 = await page.evaluate(() => ({ item: document.getElementById('nudgeItem').innerText, pills: [...document.querySelectorAll('#nudgePresets .nudge-pill')].map((p) => p.innerText + ':' + p.getAttribute('aria-checked')), share: !document.getElementById('nudgeShareRow').hidden, on: document.getElementById('nudgeShare').checked, shareText: document.getElementById('nudgeShareText').innerText }));
  ok('appointment sheet: "Today · 2:00pm · Hunslet Carr Primary"', /Nativity play/.test(sh2.item) && /Today · 2:00pm · Hunslet Carr Primary/.test(sh2.item), sh2.item);
  ok('appointment sheet: the 4 calendar messages, "Don’t forget" picked', sh2.pills.length === 4 && sh2.pills[0] === 'Don’t forget:true', JSON.stringify(sh2.pills));
  ok('appointment sheet: "Put it on Sonya’s calendar too", on', sh2.share && sh2.on && sh2.shareText === 'Put it on Sonya’s calendar too', JSON.stringify(sh2));
  await shot('3-calendar');
  await page.click('#nudgeSend'); await wait(600);
  ok('the calendar switch shared the appointment with Sonya', await page.evaluate((id) => { const r = DAYMATE.Store.get('reminders', id); return !!r.circleId && r.circleId === DAYMATE.Account.circle.id; }, rid));
  ok('… and the nudge went (2 sent)', await page.evaluate(() => window.__be.nudges.length === 2 && window.__be.nudges[1].kind === 'reminder' && window.__be.nudges[1].msg === 'forget'));
  await page.evaluate((id) => DAYMATE.views.openReminderSheet(id), rid); await page.waitForSelector('#m-reminder.is-open'); await wait(150);
  ok('edit sheet shows "Asked Sonya · just now"', (await page.$eval('#reminderNudgeLine', (e) => (e.hidden ? '' : e.innerText))) === 'Asked Sonya · just now');
  await page.evaluate(() => DAYMATE.Modal.close('m-reminder')); await wait(300);
  // An info-only one
  await page.evaluate(() => { window.location.hash = '#/household/shopping'; }); await wait(400);
  await page.click('.shop__item .nudge-btn[aria-label="Send Milk to Sonya"]'); await page.waitForSelector('#m-nudge.is-open');
  await page.click('#nudgePresets [data-msg="have"]'); await page.click('#nudgeSend'); await wait(500);
  ok('"I’ve got it, don’t worry" shows "Told Sonya"', /Told Sonya/.test(await page.$eval('.shop__item:not(.is-checked) .nudge-line', (e) => e.innerText).catch(() => '')) || /Told Sonya/.test(await page.evaluate(() => document.getElementById('shoppingList').innerText)));

  // Sonya's phone
  await page.evaluate(async ({ S }) => { await window.__as(S, 'sonya@example.com'); window.location.hash = '#/home'; }, { S }); await wait(500);
  const cards = await page.$$eval('#nudgeInbox .nudge-card', (c) => c.map((x) => ({ msg: x.querySelector('.nudge-card__msg').innerText, from: x.querySelector('.nudge-card__head b').innerText, btns: [...x.querySelectorAll('.nudge-card__btns .btn')].map((b) => b.innerText.trim()) })));
  ok('Sonya: 3 cards at the top of Home, newest first', cards.length === 3 && cards[0].msg === 'I’ve got it, don’t worry' && cards[2].msg === 'Can you grab this?', JSON.stringify(cards));
  ok('… from "Luke", with On it / Got it already / Can’t today', cards[2] && cards[2].from === 'Luke' && cards[2].btns.join('|') === 'On it|Got it already|Can’t today', JSON.stringify(cards[2]));
  ok('… the info one only has OK', cards[0] && cards[0].btns.join('|') === 'OK', JSON.stringify(cards[0]));
  ok('… the note shows on the card', /the Ocean Spray one/.test(await page.$eval('#nudgeInbox', (e) => e.innerText)));
  ok('… above the widgets', await page.evaluate(() => { const i = document.getElementById('nudgeInbox'), g = document.querySelector('#view-home .home-grid'); return !!(i.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING); }));
  await shot('4-sonya-home');
  await page.evaluate(() => { window.location.hash = '#/notifications'; }); await wait(500);
  ok('the bell list shows them under "From Luke"', /From Luke/.test(await page.evaluate(() => (document.querySelector('#view-notifications .nudge-bell') || {}).innerText || '')));
  await page.evaluate(() => { window.location.hash = '#/home'; }); await wait(400);
  const grabId = await page.evaluate(() => window.__be.nudges[0].id), remId = await page.evaluate(() => window.__be.nudges[1].id), haveId = await page.evaluate(() => window.__be.nudges[2].id);
  await page.click(`#nudgeInbox .nudge-card[data-id="${grabId}"] [data-answer="got_it"]`); await wait(400);
  ok('Got it already: saved, ticks the shopping item, pushes back', await page.evaluate((id) => { const n = window.__be.nudges.find((x) => x.id === id); const it = DAYMATE.Store.state.shopping.find((s) => s.name === 'Cranberry sauce'); return n.answer === 'got_it' && it.checked === true && window.__be.pushes.some((p) => p.from === n.to_user && p.body && p.body.id === id); }, grabId));
  await page.click(`#nudgeInbox .nudge-card[data-id="${remId}"] [data-answer="on_it"]`); await wait(300);
  await page.click(`#nudgeInbox .nudge-card[data-id="${haveId}"] [data-answer="ok"]`); await wait(300);
  ok('On it and OK saved; OK sends no push back', await page.evaluate(({ remId, haveId }) => { const b = window.__be; return b.nudges.find((x) => x.id === remId).answer === 'on_it' && b.nudges.find((x) => x.id === haveId).answer === 'ok' && !b.pushes.some((p) => p.body && p.body.id === haveId && p.from !== b.nudges[2].from_user); }, { remId, haveId }));
  ok('answered cards leave Home', await page.$eval('#nudgeInbox', (e) => e.hidden && !e.querySelector('.nudge-card')));

  // Dismiss + Can't today
  await page.evaluate(async ({ L, S }) => { await window.__as(L, 'luke@example.com'); }, { L, S });
  const rid2 = await page.evaluate(async () => { const { Store, helpers } = DAYMATE; const r = Store.add('reminders', { kind: 'reminder', title: 'Bins out', date: helpers.todayStr(), time: '19:00', note: '', category: 'home', repeat: '', important: false, done: false }); const { session } = await import('./js/session.js');
    await session.client.rpc('nudge_send', { p_kind: 'reminder', p_item_id: r.id, p_item_title: r.title, p_item_detail: '', p_msg: 'do', p_note: '' });
    await session.client.rpc('nudge_send', { p_kind: 'shopping', p_item_id: 'x', p_item_title: 'Bread', p_item_detail: '', p_msg: 'passing', p_note: '' }); return r.id; });
  await page.evaluate(async ({ S }) => { await window.__as(S, 'sonya@example.com'); window.location.hash = '#/home'; }, { S }); await wait(400);
  const doId = await page.evaluate(() => window.__be.nudges[3].id), breadId = await page.evaluate(() => window.__be.nudges[4].id);
  await page.click(`#nudgeInbox .nudge-card[data-id="${doId}"] [data-answer="cant"]`); await wait(300);
  await page.click(`#nudgeInbox .nudge-card[data-id="${breadId}"] .nudge-card__x`); await wait(300);
  ok("Can't today saved; Dismiss marks it seen and hides it", await page.evaluate(({ doId, breadId }) => { const b = window.__be; return b.nudges.find((x) => x.id === doId).answer === 'cant' && !!b.nudges.find((x) => x.id === breadId).seen_at && !document.querySelector(`#nudgeInbox [data-id="${breadId}"]`); }, { doId, breadId }));

  // Back on Luke's phone: the answers show
  await page.evaluate(async ({ L }) => { await window.__as(L, 'luke@example.com'); }, { L });
  await page.evaluate((id) => DAYMATE.views.openReminderSheet(id), rid); await page.waitForSelector('#m-reminder.is-open'); await wait(150);
  ok('Luke sees "Sonya’s on it" on the appointment', (await page.$eval('#reminderNudgeLine', (e) => e.innerText)) === 'Sonya’s on it');
  await page.evaluate((id) => { DAYMATE.Modal.close('m-reminder'); }, rid); await wait(300);
  await page.evaluate((id) => DAYMATE.views.openReminderSheet(id), rid2); await page.waitForSelector('#m-reminder.is-open'); await wait(150);
  ok('… and "Sonya can’t today" on the reminder', (await page.$eval('#reminderNudgeLine', (e) => e.innerText)) === 'Sonya can’t today');
  await page.evaluate(() => DAYMATE.Modal.close('m-reminder')); await wait(300);

  // Daily limit
  await page.evaluate(() => { window.__be.nudgeLimit = window.__be.nudges.filter((n) => n.from_user === DAYMATE.Account.user.id).length; window.location.hash = '#/household/shopping'; }); await wait(400);
  await page.click('.shop__item .nudge-btn'); await page.waitForSelector('#m-nudge.is-open'); await page.click('#nudgeSend'); await wait(400);
  ok('daily limit: says so and keeps the sheet open', /send more tomorrow/.test(await page.$eval('#nudgeError', (e) => e.innerText)) && await page.evaluate(() => DAYMATE.Modal.isOpen('m-nudge')));
  await page.evaluate(() => DAYMATE.Modal.close('m-nudge')); await wait(300);

  // Without migration 036 the feature hides itself
  await page.evaluate(() => { window.__be.noNudges = true; window.dispatchEvent(new Event('hivora:nudge-refresh')); }); await wait(400);
  ok('database without 036: no send buttons, no errors', (await page.$$('.shop__item .nudge-btn')).length === 0);
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const f = results.filter((x) => !x).length; console.log(`\n${results.length - f}/${results.length} passed`); process.exit(f ? 1 : 0);
})();
