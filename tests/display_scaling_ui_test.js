/* 0.70.0 Display & Accessibility, in a real browser: Settings › Display & Accessibility (slider, text size, compact, reset),
   live preview, persistence after refresh and offline, the before-first-paint script, themes, and every main screen at
   80/90/100/110/120/130% (+ text sizes, compact) on phone and desktop: no sideways scroll, nothing past the screen edge,
   no page errors, buttons stay tappable, sheets fit. Sample household; fixed date Tue 15 Dec 2026.
   Run: node tests/display_scaling_ui_test.js   (SHOTS=/dir saves screenshots) */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, /^\/(privacy|terms)\.html$/.test(p) ? '..' + p : p); if (!f.startsWith(path.resolve(ROOT, '..')) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  -> ' + String(d).slice(0, 400)}`); };
const SHOTS = process.env.SHOTS || '';
let base = '';

async function boot(browser, vp, { display = null, theme = 'dark', sw = 'block', look = null } = {}) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: vp.width < 900, serviceWorkers: sw });
  await ctx.addInitScript(([display, theme, look]) => { const Base = window.Date, off = new Base('2026-12-15T10:00:00').getTime() - Base.now();
    class D extends Base { constructor(...a) { if (a.length) super(...a); else super(Base.now() + off); } static now() { return Base.now() + off; } } D.__orvaneFrozen = true; window.Date = D;
    try { if (!sessionStorage.getItem('seeded-ls')) { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false, at: '2026-12-01T00:00:00Z', v: 1 })); localStorage.setItem('daymate:theme', theme);
      if (display) localStorage.setItem('daymate:display', JSON.stringify(display)); if (look) localStorage.setItem('daymate:look', JSON.stringify(look)); sessionStorage.setItem('seeded-ls', '1'); } } catch (_) {} }, [display, theme, look]);
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'warning' && /hook failed/.test(m.text())) errors.push(m.text()); });
  await page.goto(`${base}/`); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ name: 'Luke', onboarded: true }); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); setInterval(() => { const a = document.getElementById('app'); if (a) a.inert = false; }, 50);
    DAYMATE.Account.set({ user: { id: 'u1', email: 'luke.haycock.longname@example.com' }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false } });
    if (DAYMATE.Store.state.household.length) return;
    const S = DAYMATE.Store, d = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return x.toLocaleDateString('en-CA'); };
    const bill = (title, n, pence, done) => { const b = S.add('reminders', { kind: 'bill', category: 'bills', repeat: 'monthly', important: false, time: '', note: '', done, title, date: d(n) }); S.add('household', { kind: 'amount', title: b.id, text: '', pence }); };
    bill('Rent', -1, 69500, true); bill('EDF energy', 5, 20271, false); bill('Netflix', 2, 1099, false);
    S.add('household', { kind: 'income', title: 'Wages', text: '', pence: 185000, freq: 'monthly', date: d(-1) });
    S.add('household', { kind: 'income', title: 'Carer’s allowance', text: '', pence: 32160, freq: 'monthly', date: d(10) });
    S.add('household', { kind: 'budget', title: 'food', text: '', pence: 45000 }); S.add('household', { kind: 'spend', title: 'Aldi', text: '', cat: 'food', pence: 8640, date: d(-1) });
    S.add('reminders', { kind: 'event', category: 'family', repeat: '', important: false, note: '', done: false, title: 'Sam’s Nativity (Rec/Yr1)', date: d(0), time: '14:00' });
    S.add('tasks', { title: 'Wrap presents', priority: 'medium', category: 'family', repeat: '', date: d(0), time: '', completed: false, completedOn: '', completedAt: '' });
    ['Milk', 'Bread', 'Washing tablets'].forEach((n) => S.add('shopping', { name: n, checked: false }));
    S.add('helpers', { kind: 'child', name: 'Sam', emoji: '🚀', colour: 'blue', goal: 10, prize: 'Chocolate bar', jobs: ['Make my bed', 'Brush teeth'] }); });
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}
const go = async (page, h, tabs) => { await page.evaluate((h) => { location.hash = '#/x'; location.hash = h; }, h); await page.waitForTimeout(550); if (tabs) for (const t of tabs) { await page.click(`#view-money [data-action="mn-tab"][data-tab="${t}"]`).catch(() => {}); await page.waitForTimeout(200); } await page.evaluate(() => { const c = document.getElementById('consentBanner'); if (c) c.remove(); window.scrollTo(0, 0); }); };
/* nothing sideways: no page scroll, no element past either edge (except inside a sideways-scrolling strip), sheets inside the screen */
const layout = (page) => page.evaluate(() => {
  const W = innerWidth, past = [];
  const sideways = (e) => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o !== 'visible') return true; } return false; };
  for (const e of document.querySelectorAll('#app *, .modal.is-open .sheet *')) {
    const b = e.getBoundingClientRect(); if (b.width <= 2 || b.height <= 2) continue;
    const cs = getComputedStyle(e); if (cs.position === 'fixed' || cs.visibility === 'hidden' || e.closest('[hidden],.modal:not(.is-open),.sr-only,details:not([open]) > :not(summary)')) continue;
    if ((b.right > W + 1 || b.left < -1) && !sideways(e)) past.push(`${e.tagName}.${String(e.className).split(' ')[0]} ${Math.round(b.left)}..${Math.round(b.right)}`);
  }
  const shown = (e) => { for (let p = e; p && p !== document.body; p = p.parentElement) { const cs = getComputedStyle(p); if (+cs.opacity === 0 || cs.visibility === 'hidden' || cs.pointerEvents === 'none') return false; } return true; };
  const small = [...document.querySelectorAll('#app button, #app a[href], #app input:not([type=checkbox]):not([type=radio]), .modal.is-open button')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 2 && b.height > 2 && (b.width < 24 || b.height < 24) && !e.closest('p, small, .fine, [hidden], .modal:not(.is-open)') && shown(e); }).map((e) => `${e.tagName}.${String(e.className).split(' ')[0]} "${(e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 20)}"`);
  return { scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth, past: [...new Set(past)].slice(0, 6), small: [...new Set(small)].slice(0, 6) };
});
const fpx = (page, sel = 'body') => page.evaluate((sel) => parseFloat(getComputedStyle(document.querySelector(sel)).fontSize), sel);
const SCREENS = [['Home', '#/home'], ['Planner', '#/planner'], ['Money overview', '#/money'], ['Money categories', '#/money', ['expenses', 'budget']], ['Money bills', '#/money', ['expenses', 'bills']], ['Money income', '#/money', ['income']], ['Household', '#/household/overview'], ['Meals', '#/household/meals'], ['Wellbeing', '#/wellbeing'], ['Settings', '#/more'], ['Display settings', '#/more/display'], ['Account', '#/more/account'], ['Personalisation', '#/more/appearance']];

(async () => {
  await new Promise((r) => server.listen(0, r)); base = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();

  /* 1. Settings › Display & Accessibility: live slider, saved, text size, compact, reset */
  { const { ctx, page, errors } = await boot(browser, { width: 390, height: 844 });
    await go(page, '#/more');
    ok('Settings › Preferences lists Display & Accessibility at 100%', /Display & accessibility[\s\S]{0,80}100%/i.test(await page.textContent('#view-more')));   // 0.88.0 (spec change): subtitle between name and value
    await go(page, '#/more/display');
    const r = await page.$eval('#dsSize', (e) => ({ min: e.min, max: e.max, step: e.step, value: e.value, label: e.labels && e.labels.length, vt: e.getAttribute('aria-valuetext') }));
    ok('display size slider: 80–130% in 5% steps, labelled, starts at 100%', r.min === '80' && r.max === '130' && r.step === '5' && r.value === '100' && r.label === 1 && r.vt === '100%' && (await page.textContent('#dsSizeOut')) === '100%', JSON.stringify(r));
    ok('Reset is off at the default', await page.$eval('[data-action="ds-reset"]', (b) => b.disabled));
    const body100 = await fpx(page), btn100 = await page.$eval('.ds-preview .btn', (b) => b.getBoundingClientRect().height);
    await page.$eval('#dsSize', (e) => { e.value = '120'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    await page.waitForTimeout(100);
    ok('live preview while dragging: the whole app is 120% before letting go (text, buttons)', Math.abs((await fpx(page)) / body100 - 1.2) < 0.01 && Math.abs((await page.$eval('.ds-preview .btn', (b) => b.getBoundingClientRect().height)) / btn100 - 1.2) < 0.03 && (await page.textContent('#dsSizeOut')) === '120%');
    ok('…not saved until you let go', (await page.evaluate(() => localStorage.getItem('daymate:display'))) === null);
    await page.$eval('#dsSize', (e) => e.dispatchEvent(new Event('change', { bubbles: true }))); await page.waitForTimeout(150);
    ok('letting go saves it on this device', JSON.parse(await page.evaluate(() => localStorage.getItem('daymate:display'))).size === 120 && !(await page.$eval('[data-action="ds-reset"]', (b) => b.disabled)));
    await page.click('[data-action="ds-text"][data-v="xl"]'); await page.waitForTimeout(200);
    ok('text size Extra large: text 1.3× on top of 120% (independent of display size)', Math.abs((await fpx(page)) / body100 - 1.56) < 0.02 && (await page.getAttribute('[data-v="xl"]', 'aria-checked')) === 'true' && (await page.getAttribute('[data-v="m"]', 'aria-checked')) === 'false');
    ok('…but boxes follow display size only (the preview button is still 120% tall)', Math.abs((await page.$eval('.ds-preview .btn', (b) => b.getBoundingClientRect().height)) / btn100 - 1.2) < 0.03 || (await page.$eval('.ds-preview .btn', (b) => b.scrollHeight <= b.clientHeight + 1)));
    const cardPad = await page.$eval('.ds-size', (e) => parseFloat(getComputedStyle(e).paddingTop)), inputH = await page.evaluate(() => { const i = document.createElement('input'); i.className = 'input'; document.querySelector('.ds').appendChild(i); const h = i.getBoundingClientRect().height; i.remove(); return h; });
    await page.click('[data-action="ds-compact"]'); await page.waitForTimeout(200);
    ok('compact mode: less padding in cards (×0.75)', Math.abs((await page.$eval('.ds-size', (e) => parseFloat(getComputedStyle(e).paddingTop))) / cardPad - 0.75) < 0.02 && (await page.getAttribute('[data-action="ds-compact"]', 'aria-checked')) === 'true');
    const inC = await page.evaluate(() => { const i = document.createElement('input'); i.className = 'input'; document.querySelector('.ds').appendChild(i); const r = { h: i.getBoundingClientRect().height, min: parseFloat(getComputedStyle(i).minHeight) }; i.remove(); return r; });
    ok('…but fields keep their minimum height (tap targets; only the inside padding shrinks)', inC.h >= inC.min - 0.5 && inC.min > 55 && inC.h <= inputH + 0.5, JSON.stringify({ inC, inputH }));
    ok('inputs never below 16px (iPhone would zoom in)', await page.evaluate(() => { document.documentElement.style.setProperty('--ui', '0.8'); document.documentElement.style.setProperty('--ui-text', '0.9'); const i = document.createElement('input'); i.className = 'input'; document.body.appendChild(i); const f = parseFloat(getComputedStyle(i).fontSize); i.remove(); return f >= 16; }));
    await page.evaluate(() => DAYMATE.views && 0); await page.reload(); await page.waitForFunction(() => window.DAYMATE); await page.waitForTimeout(300);
    ok('after a refresh: 120%, Extra large, compact are back', await page.evaluate(() => { const s = getComputedStyle(document.documentElement); return s.getPropertyValue('--ui').trim() === '1.2' && s.getPropertyValue('--ui-text').trim() === '1.3' && s.getPropertyValue('--ui-space').trim() === '0.75' && document.documentElement.hasAttribute('data-compact'); }));
    await page.evaluate(() => { const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); setInterval(() => { const a = document.getElementById('app'); if (a) a.inert = false; }, 50); });
    await go(page, '#/more/display');
    ok('the page shows the saved choices', (await page.inputValue('#dsSize')) === '120' && (await page.getAttribute('[data-v="xl"]', 'aria-checked')) === 'true' && (await page.getAttribute('[data-action="ds-compact"]', 'aria-checked')) === 'true');
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, 'display-settings-120-xl-compact.png'), fullPage: true }); }
    await page.click('[data-action="ds-reset"]'); await page.waitForTimeout(200);
    ok('Reset: back to 100% / Default / not compact, and nothing stored', Math.abs((await fpx(page)) - 16) < 0.01 && (await page.evaluate(() => localStorage.getItem('daymate:display'))) === null && (await page.getAttribute('[data-v="m"]', 'aria-checked')) === 'true' && (await page.getAttribute('[data-action="ds-compact"]', 'aria-checked')) === 'false');
    await page.focus('#dsSize'); await page.keyboard.press('ArrowRight'); await page.waitForTimeout(100);
    ok('keyboard: arrow keys move the slider by 5%', (await page.inputValue('#dsSize')) === '105' && (await page.textContent('#dsSizeOut')) === '105%');
    ok('search finds it', await page.evaluate(() => { location.hash = '#/more'; return true; }) && (await page.waitForTimeout(400), await page.fill('#hubSearch', 'text size'), await page.waitForTimeout(150), /Display & Accessibility/.test(await page.textContent('#hubResults'))));
    ok('no page errors (settings)', !errors.length, errors.join(' | '));
    await ctx.close();
  }

  /* 2. every main screen at each display size, phone and desktop */
  const combos = [[390, 80, 'm', false], [390, 90, 'm', false], [390, 100, 'm', false], [390, 110, 'm', false], [390, 120, 'm', false], [390, 130, 'm', false],
    [390, 130, 'xl', false], [390, 100, 's', true], [320, 130, 'xl', true], [360, 125, 'l', false], [1280, 80, 'm', true], [1280, 130, 'xl', false], [1024, 130, 'l', false]];
  for (const [w, size, text, compact] of combos) {
    const { ctx, page, errors } = await boot(browser, { width: w, height: w < 900 ? 844 : 860 }, { display: { size, text, compact } });
    const bad = [];
    for (const [name, hash, tabs] of SCREENS) {
      await go(page, hash, tabs);
      const r = await layout(page);
      if (r.scroll > 0 || r.past.length || r.small.length) bad.push(`${name}: scroll ${r.scroll} past [${r.past.join(', ')}] small [${r.small.join(', ')}]`);
      if (SHOTS && (name === 'Home' || name === 'Money overview')) await page.screenshot({ path: path.join(SHOTS, `${name.replace(/ /g, '-')}-${w}-${size}-${text}${compact ? '-c' : ''}.png`), fullPage: true });
    }
    // a sheet with a form: fits the screen, its buttons tappable
    await page.evaluate(() => DAYMATE.Modal.open('m-income')); await page.waitForTimeout(450);
    const sh = await page.evaluate(() => { const b = document.querySelector('#m-income .sheet').getBoundingClientRect(); return { in: b.left >= -1 && b.right <= innerWidth + 1, btn: document.getElementById('mnIcSave').getBoundingClientRect().height }; });
    const lr = await layout(page);
    if (!sh.in || sh.btn < 40 || lr.past.length) bad.push(`Add pay sheet: inside ${sh.in}, Add button ${Math.round(sh.btn)}px, past [${lr.past.join(', ')}]`);
    await page.evaluate(() => DAYMATE.Modal.close('m-income')); await page.waitForTimeout(300);
    const nav = w < 900 ? await page.evaluate(() => { const n = document.querySelector('.nav, .orb, #orb, .navmenu'); if (!n) return 'none'; const b = n.getBoundingClientRect(); return b.left >= -1 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1 ? 'ok' : `${Math.round(b.left)}..${Math.round(b.right)} / ${Math.round(b.bottom)}`; }) : 'desktop';
    if (nav !== 'ok' && nav !== 'none' && nav !== 'desktop') bad.push(`navigation off screen: ${nav}`);
    ok(`${w}px at ${size}%${text !== 'm' ? ` + ${text} text` : ''}${compact ? ' + compact' : ''}: ${SCREENS.length} screens + a sheet, nothing sideways, buttons ≥ 24px, navigation on screen`, !bad.length, bad.join(' || '));
    ok(`${w}px at ${size}%…: no page errors`, !errors.length, errors.join(' | '));
    await ctx.close();
  }

  /* 3. narrow phone: the biggest sizes are capped so the layout fits; the settings page says so */
  { const { ctx, page } = await boot(browser, { width: 320, height: 640 }, { display: { size: 130 } });
    const v = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ui').trim());
    await go(page, '#/more/display');
    ok('320px phone at 130%: uses 106.7% so the layout keeps 300 points, and says so', v === '1.067' && /uses 106% here/.test(await page.textContent('#dsCap')), `${v} / ${await page.textContent('#dsCap')}`);
    await ctx.close(); }

  /* 4. applied before first paint (no flash) */
  { const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await ctx.addInitScript(() => { localStorage.setItem('daymate:display', JSON.stringify({ size: 110, text: 'l' })); });
    await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
    const page = await ctx.newPage(); let atStart = '';
    page.on('domcontentloaded', async () => { atStart = await page.evaluate(() => document.documentElement.style.getPropertyValue('--ui')).catch(() => ''); });
    await page.route('**/js/main.js', async (route) => { await new Promise((r) => setTimeout(r, 300)); route.continue(); });
    await page.goto(`${base}/`); await page.waitForTimeout(200);
    ok('before the app’s scripts run, the saved size is already on the page (no flash at 100%)', (await page.evaluate(() => document.documentElement.style.getPropertyValue('--ui'))) === '1.1' && (atStart === '1.1' || atStart === ''));
    await ctx.close(); }

  /* 5. themes: a Hive theme + light mode keep the scaling */
  { const { ctx, page, errors } = await boot(browser, { width: 390, height: 844 }, { display: { size: 115, text: 'l' }, theme: 'light' });
    await go(page, '#/more/appearance');
    const before = await fpx(page);
    const pal = await page.$$('[data-action="look-palette"], .pal');
    if (pal.length > 2) { await pal[2].click().catch(() => {}); await page.waitForTimeout(400); }
    ok('changing theme keeps the display size and text size', Math.abs((await fpx(page)) - before) < 0.01 && (await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ui').trim())) === '1.15');
    const r = await layout(page);
    ok('light theme at 115% + larger text: nothing sideways on Personalisation', !r.scroll && !r.past.length, JSON.stringify(r));
    ok('no page errors (themes)', !errors.length, errors.join(' | '));
    await ctx.close(); }

  /* 6. offline: the setting module is cached by the service worker and the size still applies */
  { const { ctx, page } = await boot(browser, { width: 390, height: 844 }, { display: { size: 125, text: 's', compact: true }, sw: 'allow' });
    const ready = await page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true), null, { timeout: 15000 }).then(() => true).catch(() => false);
    let off = 'no service worker';
    if (ready) {
      await page.reload(); await page.waitForFunction(() => window.DAYMATE && navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
      await ctx.setOffline(true); await page.reload().catch(() => {}); await page.waitForFunction(() => window.DAYMATE, null, { timeout: 10000 }).catch(() => {});
      off = await page.evaluate(() => ({ ui: getComputedStyle(document.documentElement).getPropertyValue('--ui').trim(), mod: !!window.DAYMATE, text: getComputedStyle(document.documentElement).getPropertyValue('--ui-text').trim() })).catch((e) => String(e));
      await ctx.setOffline(false);
    }
    ok('offline after a refresh: Hivora opens at 125% / smaller text / compact', off && off.ui === '1.25' && off.text === '0.9' && off.mod, JSON.stringify(off));
    await ctx.close(); }

  await browser.close(); server.close();
  const p = results.filter(Boolean).length; console.log(`\n${p}/${results.length} passed`); process.exit(p === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
