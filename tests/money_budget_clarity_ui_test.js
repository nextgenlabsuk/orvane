// Money 0.54.0: budget shows bills still due, what's in each category, and a per-day figure.   Run: node tests/money_budget_clarity_ui_test.js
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
  const day = await page.evaluate(() => {
    const { Store } = DAYMATE; Store.setSettings({ onboarded: true, name: 'Luke' }); DAYMATE.Modal.close('m-welcome');
    DAYMATE.Account.set({ user: { id: 'u1', email: 'a@b.c' }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false } });
    const t = DAYMATE.helpers.todayStr(), ym = t.slice(0, 7), last = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0).getDate();
    const bill = (title, d, p, bc, done) => { const r = Store.add('reminders', { title, kind: 'bill', category: 'bills', repeat: '', important: false, date: `${ym}-${d}`, time: '', note: '', done }); Store.add('household', { kind: 'amount', title: r.id, text: '', pence: p, ...(bc ? { bc } : {}) }); };
    bill('Go Skippy', '01', 5101, 'transport', true); bill('Halfords', String(last).padStart(2, '0'), 5856, 'transport', false);
    [['food', 40000], ['transport', 24500]].forEach(([c, p]) => Store.add('household', { kind: 'budget', title: c, text: '', pence: p }));
    Store.add('household', { kind: 'spend', title: 'Fuel', text: '', pence: 3000, date: `${ym}-01`, cat: 'transport' });
    window.location.hash = '#/money';
    return { left: last - Number(t.slice(8, 10)) + 1 };
  });
  await page.waitForSelector('[data-action="mn-tab"][data-tab="expenses"]', { timeout: 60000 }); await page.click('[data-action="mn-tab"][data-tab="expenses"]').then(() => page.click('[data-action="mn-tab"][data-tab="budget"]')); await page.waitForTimeout(400);
  const tr = await page.textContent('.mn-cat[data-cat="transport"]');
  ok('transport shows what was spent', /£81\.01/.test(tr), tr);
  ok('transport shows Halfords still due and what is free', /£58\.56 still due · £105\.43 free/.test(tr), tr);
  ok('bar has a lighter "due" part', !!(await page.$('.mn-cat[data-cat="transport"] .mn-bar__due')));
  ok('per-day figure for the days left', new RegExp(`a day for ${day.left} day`).test(tr), tr);
  ok('summary shows Still due and Budget left (0.73.0 name)', /Still due[\s\S]*£58\.56[\s\S]*Budget left[\s\S]*£505\.43/.test(await page.textContent('.mn-sum')), await page.textContent('.mn-sum'));
  // 0.66.0: the category opens its transactions: fuel and the paid bill, with the due bill under Still due
  await page.click('.mn-cat[data-cat="transport"] [data-action="mn-cat-open"]'); await page.waitForTimeout(300);
  const its = await page.$$eval('.mn-sec--spend .mn-tx', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
  const due = await page.$$eval('.mn-sec--txdue .mn-tx', (els) => els.map((e) => e.textContent.replace(/\s+/g, ' ').trim()));
  ok('Transport transactions: fuel and the paid bill; Halfords still due', its.length === 2 && /Fuel/.test(its.join()) && /Go Skippy.*Bill/.test(its.join()) && due.length === 1 && /Halfords/.test(due[0]), JSON.stringify([its, due]));
  ok('the category card shows spent of budget', /£81\.01 spent of £245\.00/.test(await page.textContent('.mn-txcat')), await page.textContent('.mn-txcat'));
  await page.click('.mn-txcat [data-action="mn-budget"]'); await page.waitForSelector('#m-budget.is-open');
  ok('Edit budget opens its budget', /Transport budget/.test(await page.textContent('#mnBdTitle')));
  // 0.55.0 / 0.73.0 (spec change): After your budgets (was Spare after budget, on Overview) now sits on Categories
  await page.evaluate(() => DAYMATE.Modal.close('m-budget')); await page.waitForTimeout(300);
  await page.click('[data-action="mn-tab"][data-tab="budget"]'); await page.waitForTimeout(400);
  const hero = (await page.textContent('#view-money .mn-hero--spare')).replace(/\s+/g, ' ');
  ok('Categories shows After your budgets, with the working', /After your budgets|Short after your budgets/.test(hero) && /£505\.43 your budgets can still spend/.test(hero), hero);
  ok('…compared with the plan (pay − whole budget)', /(below|above) your plan of|Right on your plan/.test(hero), hero);
  ok('spending is logged (fuel): no "nothing logged" nudge', !/No spending logged this month/.test(hero), hero);
  await page.click('[data-action="mn-tab"][data-tab="overview"]'); await page.waitForTimeout(400);
  ok('Overview no longer shows the budget figure (it’s about cash)', !(await page.$('#view-money .mn-page[data-tab="overview"] .mn-hero--spare')));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close();
  const failed = results.filter((x) => !x).length; console.log(`\n${results.length - failed}/${results.length} passed`); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
