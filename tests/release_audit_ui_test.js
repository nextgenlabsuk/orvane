/* 0.68.0 public-release audit fixes, on the real app with a sample household (fixed date Tue 15 Dec 2026):
   Categories "Over budget" only counts categories that have a budget; the Spare plan counts bills outside a budget;
   Income tab says what's in vs still to come; Household tabs keep the picked tab in view at 320px; sheets opened without
   a field to focus (Add pay, Give a star) still take focus; "Change dates" is tall enough to tap.
   Run: node tests/release_audit_ui_test.js */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  -> ' + d}`); };

async function boot(browser, vp) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { const Base = window.Date, off = new Base('2026-12-15T10:00:00').getTime() - Base.now();
    class D extends Base { constructor(...a) { if (a.length) super(...a); else super(Base.now() + off); } static now() { return Base.now() + off; } } D.__orvaneFrozen = true; window.Date = D;
    try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false, at: '2026-12-01T00:00:00Z', v: 1 })); } catch (_) {} });
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'warning' && /hook failed/.test(m.text())) errors.push(m.text()); });
  await page.goto(`http://localhost:${server.address().port}/`); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ name: 'Luke', onboarded: true }); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); setInterval(() => { const a = document.getElementById('app'); if (a) a.inert = false; }, 50);
    DAYMATE.Account.set({ user: { id: 'u1', email: 'a@b.c' }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false } });
    const S = DAYMATE.Store;
    const bill = (title, date, pence, done, bc) => { const b = S.add('reminders', { kind: 'bill', category: 'bills', repeat: '', important: false, time: '', note: '', done, title, date }); S.add('household', { kind: 'amount', title: b.id, text: '', pence, bc }); };
    bill('Rent', '2026-12-14', 69500, true, 'home'); bill('EDF', '2026-12-20', 20271, false, 'bills'); bill('Netflix', '2026-12-17', 1099, false, 'fun');
    S.add('household', { kind: 'income', title: 'Wages', text: '', pence: 185000, freq: 'once', date: '2026-12-14' });
    S.add('household', { kind: 'income', title: 'Carers', text: '', pence: 32160, freq: 'once', date: '2026-12-25' });
    S.add('household', { kind: 'budget', title: 'food', text: '', pence: 45000 }); S.add('household', { kind: 'budget', title: 'fun', text: '', pence: 8000 });
    S.add('household', { kind: 'spend', title: 'Aldi', text: '', cat: 'food', pence: 8640, date: '2026-12-14' });
    S.add('helpers', { kind: 'child', name: 'Sam', emoji: '🚀', colour: 'blue', goal: 10, prize: 'Chocolate bar', jobs: [] }); });
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}
const go = async (page, h) => { await page.evaluate((h) => { location.hash = '#/x'; location.hash = h; }, h); await page.waitForTimeout(450); };

(async () => {
  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch();
  { const { ctx, page, errors } = await boot(browser, { width: 390, height: 844 });
    await go(page, '#/money');
    // Money: income 2,171.60; bills 908.70 (rent 695 home, EDF 202.71 bills, Netflix 10.99 fun); spending 86.40 → Left 1,176.50
    // budgets: food 450 − 86.40 = 363.60; fun 80 − 10.99 = 69.01 → still to spend 432.61 → spare 743.89
    // bills outside a budget: rent 695 + EDF 202.71 = 897.71 → plan = 2,171.60 − 530 − 897.71 = 743.89 → on plan
    // 0.69.0: "You have now" leads (pay that arrived 1,850 − rent paid 695 − spending 86.40 = 1,068.60); expected 321.60 (Carers,
    // 25 Dec); projected = 1,068.60 − bills still due (EDF 202.71 + Netflix 10.99 = 213.70) + 321.60 = 1,176.50 (= Left). Spare follows.
    const have = (await page.textContent('#view-money .mn-hero--have')).replace(/\s+/g, ' ');
    ok('0.69.0: You have now £1,068.60 (worked out by hand), expected pay not in it', /You have now ?£1,068\.60/.test(have), have.slice(0, 200));
    // 0.73.0 (spec change): Expected → Coming in, Projected → By month end; the budget figure moved from Overview to Categories
    ok('0.69.0: Coming in +£321.60 (Carers, 25 Dec) and By month end £1,176.50, labelled a forecast', /Coming in ?\+£321\.60 ?Carers Fri 25 Dec/.test(have) && /By month end ?£1,176\.50/.test(have) && /forecast/.test(have), have.slice(0, 300));
    await page.click('#view-money [data-action="mn-tab"][data-tab="expenses"]'); await page.waitForTimeout(250); await page.click('#view-money [data-action="mn-tab"][data-tab="budget"]'); await page.waitForTimeout(300);
    const hero = (await page.textContent('#view-money .mn-hero--spare')).replace(/\s+/g, ' ');
    ok('After your budgets £743.89 (worked out by hand)', /£743\.89/.test(hero), hero.slice(0, 200));
    ok('…and it says "right on your plan", not "below"', /Right on your plan of £743\.89/.test(hero) && !/below/.test(hero), hero);
    ok('plan line names the bills outside a budget', /bills outside a budget £897\.71/.test(hero), hero);
    const sum = (await page.textContent('#view-money .mn-sum')).replace(/\s+/g, ' ');
    ok('Categories: no "Over budget" when every budget has money left (rent has no budget)', /Budget left\s*£432\.61/.test(sum) && !/Over budget/.test(sum), sum);
    ok('Categories: says how much is in categories with no budget (£897.71)', /£897\.71 is in categories with no budget/.test(sum), sum);
    const h = await page.evaluate(() => document.querySelector('#view-money .mn-month__dates').getBoundingClientRect().height);
    ok('"Change dates" is at least 24px tall to tap', h >= 24, h);
    await page.click('#view-money [data-action="mn-tab"][data-tab="income"]'); await page.waitForTimeout(300);
    const inc = (await page.textContent('#view-money .mn-sum')).replace(/\s+/g, ' ');
    // 0.69.0 (spec change): pay not arrived yet is labelled "expected"
    ok('Income tab: "£1,850.00 in, £321.60 expected" (matches Overview)', /£1,850\.00 in, £321\.60 expected/.test(inc) && !/Expected in/.test(inc), inc);
    await page.click('#view-money [data-action="mn-tab"][data-tab="overview"]'); await page.waitForTimeout(300);
    await page.focus('#view-money [data-action="mn-add"][data-dir="in"]'); await page.keyboard.press('Enter'); await page.waitForTimeout(450);
    ok('Add pay: focus moves into the sheet', await page.evaluate(() => document.getElementById('m-mnadd').contains(document.activeElement)));
    await page.keyboard.press('Escape'); await page.waitForTimeout(450);
    ok('…Escape closes it and focus goes back to the button', await page.evaluate(() => document.getElementById('m-mnadd').hidden && document.activeElement && document.activeElement.dataset.action === 'mn-add'));
    await go(page, '#/household/helpers');
    await page.focus('[data-action="lh-star"]'); await page.keyboard.press('Enter'); await page.waitForTimeout(450);
    ok('Give a star: focus moves into the sheet', await page.evaluate(() => document.getElementById('m-star').contains(document.activeElement)));
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    ok('no page errors', !errors.length, errors.join(' | '));
    await ctx.close(); }
  { const { ctx, page, errors } = await boot(browser, { width: 320, height: 640 });
    for (const t of ['helpers', 'notes']) {
      await go(page, `#/household/${t}`);
      const r = await page.evaluate(() => { const s = document.querySelector('#view-household .hh-tabs'), b = s.querySelector('.hh-tab.is-on'); const sr = s.getBoundingClientRect(), br = b.getBoundingClientRect(); return { inView: br.left >= sr.left - 1 && br.right <= sr.right + 1, cls: s.className }; });
      ok(`320px: the picked tab (${t}) is scrolled into view`, r.inView, JSON.stringify(r));
    }
    await go(page, '#/household/overview');
    // 0.99.5 (spec change): the tabs are a 2×3 grid, so nothing is ever off screen and there's no "more to the right" fade
    const g = await page.evaluate(() => { const s = document.querySelector('#view-household .hh-tabs'); const sr = s.getBoundingClientRect(); const bs = [...s.querySelectorAll('.hh-tab')].map((b) => b.getBoundingClientRect());
      return { n: bs.length, allIn: bs.every((b) => b.left >= sr.left - 1 && b.right <= sr.right + 1 && b.width > 60), rows: new Set(bs.map((b) => Math.round(b.top))).size, fade: s.classList.contains('has-more-r'), full: [...s.querySelectorAll('.hh-tab')].every((b) => b.scrollWidth <= b.clientWidth + 1) }; });
    ok('320px: all six tabs on screen in 2 rows, names not cut off', g.n === 6 && g.allIn && g.rows === 2 && g.full, JSON.stringify(g));
    ok('320px: no errors', !errors.length, errors.join(' | '));
    await ctx.close(); }
  await browser.close(); server.close();
  const bad = results.filter((x) => !x).length; console.log(`\n${results.length - bad}/${results.length} passed`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
