/* 0.77.0 Saved shopping lists → Add to meals (Luke, 16 Dec: "These shopping lists for meals should have a button to add it
   to a meal for the meal planner"). Fixed date Wed 16 Dec 16:15. Run: node tests/list_to_meal_ui_test.js */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const results = []; const ok = (n, c, d = '') => { results.push(c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : '  -> ' + String(d).slice(0, 400)}`); };
const SHOTS = process.env.SHOTS || '';

async function boot(browser, vp, theme = 'dark') {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: true, serviceWorkers: 'block' });
  await ctx.addInitScript((theme) => { const Base = window.Date, off = new Base('2026-12-16T16:15:00').getTime() - Base.now();
    class D extends Base { constructor(...a) { if (a.length) super(...a); else super(Base.now() + off); } static now() { return Base.now() + off; } } D.__orvaneFrozen = true; window.Date = D;
    try { localStorage.setItem('daymate:consent', JSON.stringify({ analytics: false, at: '2026-12-01T00:00:00Z', v: 1 })); localStorage.setItem('daymate:theme', theme); } catch (_) {} }, theme);
  await ctx.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'warning' && /hook failed/.test(m.text())) errors.push(m.text()); });
  await page.goto(`http://localhost:${server.address().port}/`); await page.waitForFunction(() => window.DAYMATE);
  await page.evaluate(() => { DAYMATE.Store.setSettings({ name: 'Luke', onboarded: true }); const st = document.createElement('style'); st.textContent = '#authGate{display:none!important}'; document.head.appendChild(st); setInterval(() => { const a = document.getElementById('app'); if (a) a.inert = false; }, 50);
    DAYMATE.Account.set({ user: { id: 'u1', email: 'a@b.c' }, entitlement: { plan: 'premium', status: 'active', currentPeriodEnd: null, source: 'lifetime', willRenew: false } });
    const S = DAYMATE.Store;
    const it = (n) => ({ id: crypto.randomUUID(), name: n, quantity: '', category: 'other' });
    S.add('shoplists', { name: 'Chicken and chips', items: ['chips', 'breaded chicken', 'vegan escalopes', 'onion rings'].map(it) });
    S.add('shoplists', { name: 'Chilli', items: ['chilli beans', 'chopped tomatoes', 'big bag vegan mince'].map(it) });
    S.add('meals', { kind: 'plan', title: 'Pasta bake', note: '', date: '2026-12-17', slot: 'dinner', recipeId: '' });
  });
  await page.waitForTimeout(300);
  return { ctx, page, errors };
}
const go = async (page, h) => { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(450); };
const click = (page, sel) => page.locator(sel).first().dispatchEvent('click');

(async () => {
  // logic
  const L = await import('../app/js/meals-logic.js');
  const list = { name: 'Chicken and chips', items: [{ name: 'chips' }, { name: 'breaded chicken' }, { name: 'Chips' }] };
  let r = L.listToMeal([], list, '2026-12-16', 'dinner');
  ok('logic: new → a saved meal with the list\'s items (no repeats) and a dinner on the day', r.recipe.action === 'add' && JSON.stringify(r.recipe.rec.ingredients) === '["chips","breaded chicken"]' && r.plan.action === 'add' && r.plan.rec.slot === 'dinner' && r.plan.rec.title === 'Chicken and chips' && !r.replaces);
  r = L.listToMeal([{ id: 'r1', kind: 'recipe', title: 'chicken and chips', ingredients: [] }, { id: 'p1', kind: 'plan', title: 'Pasta', date: '2026-12-16', slot: 'dinner' }], list, '2026-12-16', 'dinner');
  ok('logic: a saved meal with no ingredients gets the list\'s; the slot\'s meal is replaced (and named)', r.recipe.action === 'fill' && r.recipe.id === 'r1' && r.plan.action === 'replace' && r.plan.id === 'p1' && r.plan.rec.recipeId === 'r1' && r.replaces === 'Pasta');
  r = L.listToMeal([{ id: 'r1', kind: 'recipe', title: 'Chicken and chips', ingredients: ['own'] }], list, '2026-12-16', 'lunch');
  ok('logic: a saved meal that has its own ingredients keeps them', r.recipe.action === 'keep' && r.plan.rec.slot === 'lunch');
  ok('logic: a bad day, meal or name does nothing', L.listToMeal([], list, 'x', 'dinner') === null && L.listToMeal([], list, '2026-12-16', 'tea') === null && L.listToMeal([], { name: ' ' }, '2026-12-16', 'dinner') === null);

  await new Promise((r) => server.listen(0, r));
  const browser = await chromium.launch();
  for (const theme of ['light', 'dark']) {
    const { ctx, page, errors } = await boot(browser, { width: 390, height: 844 }, theme);
    await go(page, '#/household/shopping');
    const card = (n) => `#view-household #shopSaved .slcard:has(strong:text-is("${n}"))`;
    ok(`${theme}: each saved list has Add to meals`, (await page.$$('#view-household #shopSaved [data-action="sl-meal"]')).length === 2);
    await click(page, `${card('Chicken and chips')} [data-action="sl-meal"]`); await page.waitForTimeout(250);
    const pick = await page.textContent(`${card('Chicken and chips')} .slpick`);
    ok(`${theme}: it asks which day (Today first, 7 days) and which meal, dinner picked`, /Which day\?/.test(pick) && (await page.$$(`${card('Chicken and chips')} .slpick__day`)).length === 7 && /^Today/.test(pick.replace(/Which day\?/, '').trim()) && /Add to today’s dinner/.test(pick), pick);
    await click(page, `${card('Chicken and chips')} [data-action="sl-meal-go"]`); await page.waitForTimeout(300);
    let meals = await page.evaluate(() => DAYMATE.Store.state.meals);
    const plan = meals.find((m) => m.kind === 'plan' && m.date === '2026-12-16' && m.slot === 'dinner'), rec = meals.find((m) => m.kind === 'recipe' && m.title === 'Chicken and chips');
    ok(`${theme}: today's dinner is Chicken and chips, linked to a saved meal with its 4 items as ingredients`, plan && plan.title === 'Chicken and chips' && rec && plan.recipeId === rec.id && rec.ingredients.length === 4, JSON.stringify(meals));
    ok(`${theme}: the card is back to its buttons`, !(await page.$(`${card('Chicken and chips')} .slpick`)) && !!(await page.$(`${card('Chicken and chips')} [data-action="sl-add"]`)));
    // Chilli on tomorrow's dinner, which already has Pasta bake
    await click(page, `${card('Chilli')} [data-action="sl-meal"]`); await page.waitForTimeout(200);
    await click(page, `${card('Chilli')} .slpick__day >> nth=1`); await page.waitForTimeout(200);
    ok(`${theme}: picking tomorrow warns it replaces Pasta bake`, /Replaces Pasta bake/.test(await page.textContent(`${card('Chilli')} .slpick`)) && /Add to tomorrow’s dinner/.test(await page.textContent(`${card('Chilli')} .slpick`)));
    await click(page, `${card('Chilli')} [data-slot="lunch"]`); await page.waitForTimeout(200);
    ok(`${theme}: switching to lunch: nothing to replace`, !/Replaces/.test(await page.textContent(`${card('Chilli')} .slpick`)) && /tomorrow’s lunch/.test(await page.textContent(`${card('Chilli')} .slpick`)));
    await click(page, `${card('Chilli')} [data-slot="dinner"]`); await page.waitForTimeout(150);
    await click(page, `${card('Chilli')} [data-action="sl-meal-go"]`); await page.waitForTimeout(300);
    meals = await page.evaluate(() => DAYMATE.Store.state.meals);
    const thu = meals.filter((m) => m.kind === 'plan' && m.date === '2026-12-17' && m.slot === 'dinner');
    ok(`${theme}: tomorrow's dinner is now Chilli (replaced, not doubled)`, thu.length === 1 && thu[0].title === 'Chilli', JSON.stringify(thu));
    // Cancel does nothing
    await click(page, `${card('Chilli')} [data-action="sl-meal"]`); await page.waitForTimeout(150); await click(page, `${card('Chilli')} [data-action="sl-meal-cancel"]`); await page.waitForTimeout(200);
    ok(`${theme}: Cancel closes it and adds nothing`, !(await page.$(`${card('Chilli')} .slpick`)) && (await page.evaluate(() => DAYMATE.Store.state.meals.length)) === meals.length);
    // shows on the Meals tab, and Shop for this week can use the ingredients
    await page.$eval('#view-household .hh-tab[data-tab="meals"]', (b) => b.click()); await page.waitForTimeout(400);
    ok(`${theme}: the Meals tab shows Chicken and chips for tonight`, /Chicken and chips/.test(await page.textContent('#view-household')));
    // adding the same list again to the same slot doesn't make a second saved meal
    await page.$eval('#view-household .hh-tab[data-tab="shopping"]', (b) => b.click()); await page.waitForTimeout(400);
    await click(page, `${card('Chicken and chips')} [data-action="sl-meal"]`); await page.waitForTimeout(150); await click(page, `${card('Chicken and chips')} [data-action="sl-meal-go"]`); await page.waitForTimeout(300);
    meals = await page.evaluate(() => DAYMATE.Store.state.meals);
    ok(`${theme}: adding it again: still one saved meal and one dinner today`, meals.filter((m) => m.kind === 'recipe' && m.title === 'Chicken and chips').length === 1 && meals.filter((m) => m.kind === 'plan' && m.date === '2026-12-16' && m.slot === 'dinner').length === 1);
    const fit = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
    ok(`${theme}: no sideways scroll`, fit);
    if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await click(page, `${card('Chicken and chips')} [data-action="sl-meal"]`); await page.waitForTimeout(250); await page.locator(card('Chicken and chips')).scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(SHOTS, `list-to-meal-${theme}.png`) }); }
    ok(`${theme}: no page errors`, !errors.length, errors.join(' | '));
    await ctx.close();
  }
  await browser.close(); server.close();
  const p = results.filter(Boolean).length; console.log(`\n${p}/${results.length} passed`); process.exit(p === results.length ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
