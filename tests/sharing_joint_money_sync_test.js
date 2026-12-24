// 0.100.0 Joint account: each partner's own switch shares THEIR bank balance, spending and receipts; off = private again.
// Needs migration 040; before it the app never sends a circle id for money.   Run: node tests/sharing_joint_money_sync_test.js
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..', 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html'; const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); (f.endsWith(path.join('js', 'config.js')) ? res.end(fs.readFileSync(f, 'utf8').replace('requireLogin: true', 'requireLogin: false')) : fs.createReadStream(f).pipe(res)); });
const results = []; const ok = (n, c, d = '') => { results.push(!!c); console.log(`${c ? 'PASS' : 'FAIL'} ${n}${c ? '' : ' ' + d}`); };

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://localhost:${server.address().port}/`;
  const browser = await chromium.launch(); const ctx = await browser.newContext(); const page = await ctx.newPage(); const errors = [];
  await ctx.route(/supabase\.co|jsdelivr|googletagmanager|googlesyndication/, (r) => r.abort());
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base); await page.waitForFunction(() => window.DAYMATE); await page.addScriptTag({ path: path.join(__dirname, 'fake_supabase.js') });
  const R = await page.evaluate(async () => {
    const R = {}; const DM = window.DAYMATE; const { Store, storage, Account } = DM; const { createSync } = await import('./js/sync.js');
    const be = window.makeFakeBackend(); const UA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', UB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    be.seedUser(UA); be.seedUser(UB); be.eventsBills = true;
    const session = { sync: null };
    const signIn = async (uid, dev) => { if (session.sync) session.sync.stop(); await Store.useAdapter(storage.localAdapter(storage.userCacheKey(uid) + ':' + dev)); Store.setTracking(true); session.sync = createSync({ client: be.client(uid), user: { id: uid, email: uid }, DM }); await session.sync.sync(); return session.sync; };
    const rows = (l) => be.tables.household_info.filter((r) => r.label === l);
    localStorage.clear();
    const money = (l) => be.tables.household_info.filter((r) => r.label === l);
    await signIn(UA, 'A1');
    Store.add('household', { kind: 'balance', title: 'Bank balance', pence: 111684, at: '2026-12-24T10:00:00.000Z', day: '2026-12-24', text: '' });
    Store.add('household', { kind: 'spend', title: 'Tesco', pence: 2500, cat: 'food', date: '2026-12-24', text: '' });
    Store.add('receipts', { store: 'Morrisons', date: '2026-12-24', totalPence: 3997, items: [{ name: 'Bread', quantity: 1, pence: 140 }], spendId: '' });
    await session.sync.sync();
    const inv = (await be.client(UA).rpc('circle_create_invite')).data; await be.client(UB).rpc('circle_join', { p_code: inv.code });
    await session.sync.sync();
    // a database without 040: no switch offered, nothing sent with a circle id, no errors
    R.offerBefore = !!(Account.circle && Account.circle.jointMoney);
    R.privateBefore = money('Bank balance').every((r) => !r.circle_id) && money('Tesco').every((r) => !r.circle_id) && be.tables.receipts.every((r) => !('circle_id' in r) || !r.circle_id);
    R.okBefore = Account.syncState !== 'error';
    be.jointMoney = true; await session.sync.sync();
    R.offerAfter = !!(Account.circle && Account.circle.jointMoney);
    R.stillPrivate = money('Bank balance').every((r) => !r.circle_id) && be.tables.receipts.every((r) => !r.circle_id);
    // B sees none of it yet
    await signIn(UB, 'B1');
    R.bBefore = Store.state.household.filter((i) => i.kind === 'balance' || i.kind === 'spend').length + Store.state.receipts.length;
    // A switches on
    await signIn(UA, 'A1');
    await be.client(UA).rpc('circle_set_share_money', { p_on: true }); await session.sync.refreshCircle(); session.sync.resendMoney(); await session.sync.sync();
    const cid = Account.circle.id;
    R.aShares = money('Bank balance').every((r) => r.circle_id === cid) && money('Tesco').every((r) => r.circle_id === cid) && be.tables.receipts.every((r) => r.circle_id === cid);
    R.aSyncOk = Account.syncState !== 'error';
    // B sees A's balance, spending and receipt, marked as A's, with no copy under B
    await signIn(UB, 'B1');
    const bal = Store.state.household.find((i) => i.kind === 'balance');
    { const { bankBalance } = await import('./js/money-logic.js'); const b = bankBalance(Store.state.household); R.bFigure = b ? b.pence : null; }
    R.bSees = [!!bal && bal.pence === 111684 && bal.ownerId === UA, Store.state.household.some((i) => i.kind === 'spend' && i.title === 'Tesco'), Store.state.receipts.filter((r) => r.ownerId === UA).length].join();
    // B's own spending stays private (B hasn't switched on)
    Store.add('household', { kind: 'spend', title: 'Boots', pence: 900, cat: 'other', date: '2026-12-24', text: '' }); await session.sync.sync();
    R.bPrivate = money('Boots').every((r) => !r.circle_id) && Account.syncState !== 'error';
    // A switches off: hidden from B again
    await signIn(UA, 'A1');
    await be.client(UA).rpc('circle_set_share_money', { p_on: false }); await session.sync.refreshCircle(); session.sync.resendMoney(); await session.sync.sync();
    R.aUnshared = money('Bank balance').every((r) => !r.circle_id) && be.tables.receipts.every((r) => !r.circle_id);
    await signIn(UB, 'B1'); await session.sync.sync();
    R.bAfterOff = Store.state.household.filter((i) => (i.kind === 'balance' || i.kind === 'spend') && i.ownerId === UA).length + Store.state.receipts.filter((r) => r.ownerId === UA).length;
    return R;
  });
  ok('no switch and nothing shared before migration 040, no sync error', !R.offerBefore && R.privateBefore && R.okBefore, JSON.stringify([R.offerBefore, R.privateBefore, R.okBefore]));
  ok('switch offered once the database has it; money still private by default', R.offerAfter && R.stillPrivate, JSON.stringify([R.offerAfter, R.stillPrivate]));
  ok('partner sees none of it before the switch', R.bBefore === 0, String(R.bBefore));
  ok('switching on shares balance, spending and receipts', R.aShares && R.aSyncOk, JSON.stringify([R.aShares, R.aSyncOk]));
  ok('partner sees them, marked as the owner\'s', R.bSees === 'true,true,1', R.bSees);
  ok('partner\'s Money uses the shared bank balance', R.bFigure === 111684, String(R.bFigure));
  ok('partner\'s own spending stays private until they switch on', R.bPrivate);
  ok('switching off un-shares them', R.aUnshared);
  ok('and they disappear from the partner\'s phone', R.bAfterOff === 0, String(R.bAfterOff));
  ok('no page errors', errors.length === 0, errors.join(' | '));
  await browser.close(); server.close(); process.exit(results.every(Boolean) ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
