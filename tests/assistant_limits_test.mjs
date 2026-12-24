// Run: node --experimental-strip-types tests/assistant_limits_test.mjs
// The assistant Edge Function end to end (fake database + fake Gemini): daily allowance, plans, status, token caps, failures, usage tracking.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { pathToFileURL } from 'node:url';
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dm-ai-'));
for (const f of ['logic.ts', 'providers.ts', 'trust.ts', 'receipt.ts']) fs.copyFileSync(`supabase/functions/assistant/${f}`, path.join(tmp, f));
fs.writeFileSync(path.join(tmp, 'index.ts'), fs.readFileSync('supabase/functions/assistant/index.ts', 'utf8').replace('npm:@supabase/supabase-js@2', './fake.ts'));
fs.writeFileSync(path.join(tmp, 'fake.ts'), `
export const st: any = { premium: new Set(), usage: new Map(), settings: null, consent: true, convs: 0, rpcLog: [], pastMessages: [], failSettings: false, today: '2026-12-05' };
const key = (u: string, d: string) => u + '|' + d;
async function rpc(name: string, a: any) {
  st.rpcLog.push(name);
  if (name === 'is_premium') return { data: st.premium.has(a.p_user), error: null };
  if (name === 'dm_ai_settings') return st.failSettings ? { data: null, error: { code: 'x' } } : { data: st.settings, error: null };
  if (name === 'dm_ai_reserve') { const k = key(a.p_user, st.today); const r = st.usage.get(k) ?? { count: 0, in: 0, out: 0, model: null }; st.usage.set(k, r);
    if (r.count >= a.p_limit) return { data: [{ allowed: false, used: r.count, day: st.today }], error: null }; r.count++; return { data: [{ allowed: true, used: r.count, day: st.today }], error: null }; }
  if (name === 'dm_ai_refund') { const r = st.usage.get(key(a.p_user, a.p_day)); if (r) r.count = Math.max(0, r.count - 1); return { data: null, error: null }; }
  if (name === 'dm_ai_record') { const r = st.usage.get(key(a.p_user, a.p_day)); r.in += a.p_in; r.out += a.p_out; r.model = a.p_model; return { data: null, error: null }; }
  if (name === 'dm_ai_status') { const r = st.usage.get(key(a.p_user, st.today)); return { data: [{ used: r ? r.count : 0, day: st.today }], error: null }; }
  return { data: null, error: { code: 'nope' } };
}
function from(t: string) {
  const q: any = {};
  for (const m of ['select', 'eq', 'is', 'gte', 'lte', 'order', 'limit', 'in', 'update', 'insert', 'upsert', 'delete']) q[m] = () => q;
  const one = () => t === 'user_preferences' ? { ai_consent_at: st.consent ? 'x' : null, memory_collection_paused: true } : t === 'profiles' ? { display_name: 'T', timezone: 'Europe/London' } : t === 'ai_conversations' ? { id: '11111111-1111-4111-8111-111111111111' } : null;
  q.maybeSingle = async () => ({ data: one(), error: null }); q.single = async () => ({ data: one(), error: null });
  q.then = (res: any) => res({ data: t === 'ai_messages' ? st.pastMessages : [], error: null });
  return q;
}
export function createClient(_u: string, key: string, opts: any) {
  const auth = opts?.global?.headers?.Authorization ?? '';
  return { rpc, from, auth: { getUser: async () => { const m = /^Bearer user-(\\w+)$/.exec(auth); return m ? { data: { user: { id: m[1] } }, error: null } : { data: null, error: { message: 'bad' } }; } } };
}`);
let handler; const ENV = { SUPABASE_URL: 'u', SUPABASE_ANON_KEY: 'a', SUPABASE_SERVICE_ROLE_KEY: 's', GEMINI_API_KEY: 'g', AI_MODEL: 'test-model' };
globalThis.Deno = { serve: (fn) => { handler = fn; }, env: { get: (k) => ENV[k] } };
const calls = []; let gem = { mode: 'ok' };
globalThis.fetch = async (url, init) => {
  if (!String(url).includes('generativelanguage')) throw new Error('unexpected fetch ' + url);
  const body = JSON.parse(init.body); calls.push(body);
  if (gem.mode === '500') return new Response('boom', { status: 500 });
  if (gem.mode === '429') return new Response('slow down', { status: 429 });
  if (gem.mode === 'empty') return Response.json({ candidates: [], promptFeedback: { blockReason: 'SAFETY' } });
  if (gem.mode === 'truncated') return Response.json({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: '{"reply":"Adding' }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 1000 } });
  if (gem.mode === 'dropped') return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify({ reply: 'Done', proposals: [{ op: 'delete', ref: 'zz9' }, { op: 'add', kind: 'task', title: 'Buy milk', date: '2026-12-06' }] }) }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10 } });
  if (gem.mode === 'receipt') return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(gem.receipt) }] } }], usageMetadata: { promptTokenCount: 1800, candidatesTokenCount: 300 } });
  const um = gem.noUsage ? undefined : { promptTokenCount: 1234, candidatesTokenCount: 56 };
  return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: 'Hi there', proposals: [] }) }] } }], usageMetadata: um });
};
await import(pathToFileURL(path.join(tmp, 'index.ts')).href); const { st } = await import(pathToFileURL(path.join(tmp, 'fake.ts')).href);
const U = 'abc123', V = 'def456';
const call = async (body, who = U) => { const r = await handler(new Request('https://x', { method: 'POST', headers: { Authorization: who ? `Bearer user-${who}` : '' }, body: JSON.stringify(body) })); return { status: r.status, body: await r.json() }; };
const msg = (t = 'hello', who = U) => call({ message: t }, who);
// 0.99.0: the assistant is Premium only, so most checks run as a Premium user; resetFree() is a free account.
const reset = () => { st.premium.clear(); st.premium.add(U); st.premium.add(V); st.usage.clear(); st.settings = null; st.consent = true; st.pastMessages = []; st.failSettings = false; st.rpcLog = []; calls.length = 0; gem = { mode: 'ok' }; };
const resetFree = () => { reset(); st.premium.clear(); };
let r;

resetFree(); r = await msg(); ok(r.status === 403 && r.body.error === 'premium_required' && r.body.plan === 'free', 'free: AI refused with premium_required');
ok(!calls.length && !st.rpcLog.includes('dm_ai_reserve') && !st.usage.size, 'free: refused before any allowance is used or the AI is called');
resetFree(); for (let i = 0; i < 5; i++) r = await msg(); ok(r.status === 403 && !calls.length, 'free: repeated tries are all refused, AI never called');
resetFree(); st.consent = false; r = await msg(); ok(r.status === 403 && r.body.error === 'premium_required', 'free without consent: told it is Premium (not asked for consent)');

reset(); for (let i = 0; i < 15; i++) r = await msg(); ok(r.status === 200 && r.body.used === 15 && r.body.limit === 15 && r.body.plan === 'premium', 'premium: 15th message allowed');
r = await msg(); ok(r.status === 429 && r.body.limit === 15 && r.body.plan === 'premium', 'premium: 16th blocked');
const b4 = calls.length; r = await msg(); ok(r.status === 429 && calls.length === b4 && /T00:00:00\.000Z$/.test(r.body.resetsAt), 'premium: a blocked request never calls the AI, UTC reset time given');
ok(Date.parse(r.body.resetsAt) > Date.now() && Date.parse(r.body.resetsAt) - Date.now() <= 86400000, 'reset time is within the next 24h');

resetFree(); await msg(); st.premium.add(U); r = await msg(); ok(r.status === 200 && r.body.used === 1 && r.body.limit === 15, 'upgrading mid-day: works straight away');
reset(); for (let i = 0; i < 8; i++) await msg(); st.premium.delete(U); r = await msg(); ok(r.status === 403 && r.body.error === 'premium_required', 'premium ending mid-day: AI refused');

reset(); await msg('a', U); await msg('b', U); r = await msg('c', V); ok(r.body.used === 1, 'allowances are per user');

reset(); const rs = await Promise.all(Array.from({ length: 20 }, () => msg())); ok(rs.filter((x) => x.status === 200).length === 15 && rs.filter((x) => x.status === 429).length === 5, 'simultaneous requests: exactly 15 succeed, 5 blocked');
ok(st.usage.get(U + '|' + st.today).count === 15, 'simultaneous requests: counter ends at 15, never above');

reset(); r = await call({ message: 'hi' }, ''); ok(r.status === 401 && !st.rpcLog.includes('dm_ai_reserve') && !calls.length, 'no sign-in → 401, no allowance used, no AI call');
reset(); r = await call({ action: 'status' }, ''); ok(r.status === 401, 'status without sign-in → 401');

resetFree(); r = await call({ message: 'hi', plan: 'premium', premium: true, locked: false }); ok(r.status === 403 && r.body.error === 'premium_required' && !calls.length, 'free user claiming premium in the request is still refused');
reset(); r = await call({ message: 'hi', used: 0, limit: 999, plan: 'premium', day: '2030-01-01', userId: V, p_limit: 999 }); ok(r.body.limit === 15 && r.body.used === 1 && st.usage.has(U + '|' + st.today) && !st.usage.has(V + '|' + st.today), 'forged body fields (plan/limit/day/user) are ignored');
reset(); for (let i = 0; i < 15; i++) await msg(); r = await call({ message: 'hi', plan: 'premium', limit: 100, today: 'x' }); ok(r.status === 429, 'frontend manipulation cannot lift the limit');

reset(); await msg(); r = await call({ action: 'status' }); ok(r.status === 200 && r.body.used === 1 && r.body.limit === 15 && r.body.plan === 'premium' && r.body.locked === false && !!r.body.resetsAt, 'status reports used/limit/plan/reset');
ok(st.usage.get(U + '|' + st.today).count === 1 && calls.length === 1, 'status uses no allowance and makes no AI call');
resetFree(); r = await call({ action: 'status' }); ok(r.status === 200 && r.body.plan === 'free' && r.body.locked === true && r.body.limit === 0 && !calls.length, 'status for free: locked, no allowance, no AI call');

reset(); st.settings = [{ key: 'free_daily_messages', value: 2 }, { key: 'premium_daily_messages', value: 3 }, { key: 'max_output_tokens', value: 400 }];
await msg(); await msg(); await msg(); r = await msg(); ok(r.status === 429 && r.body.limit === 3, 'admin setting changes the premium allowance');
ok(calls[0].generationConfig.maxOutputTokens === 400, 'admin max output tokens is sent to Gemini');
reset(); st.settings = [{ key: 'free_daily_messages', value: -5 }, { key: 'premium_daily_messages', value: 'lots' }, { key: 'max_output_tokens', value: 999999 }]; r = await msg(); ok(r.body.limit === 15 && calls[0].generationConfig.maxOutputTokens === 1000, 'invalid admin values fall back to safe defaults');
reset(); st.failSettings = true; r = await msg(); ok(r.status === 200 && r.body.limit === 15, 'settings unreadable → safe defaults, not unlimited');
reset(); r = await msg(); ok(calls[0].generationConfig.maxOutputTokens === 1000, 'default output cap is 1000 tokens');

reset(); r = await msg(); const u = st.usage.get(U + '|' + st.today); ok(u.in === 1234 && u.out === 56 && u.model === 'gemini:test-model', 'tokens and model recorded from Gemini usage');
await msg(); ok(u.in === 2468 && u.out === 112 && u.count === 2, 'usage accumulates across messages');
reset(); gem.noUsage = true; await msg('hello world'); ok(st.usage.get(U + '|' + st.today).in > 0 && st.usage.get(U + '|' + st.today).out > 0, 'no usage metadata → conservative estimate recorded');

for (const mode of ['500', '429', 'empty']) { reset(); gem.mode = mode; r = await msg(); ok(r.status === 502 && ['provider_error', 'provider_busy'].includes(r.body.error), `Gemini ${mode}: friendly 502`); ok(st.usage.get(U + '|' + st.today).count === 0, `Gemini ${mode}: message given back`); ok(st.usage.get(U + '|' + st.today).in === 0, `Gemini ${mode}: no tokens recorded`); }
reset(); gem.mode = '500'; for (let i = 0; i < 8; i++) await msg(); gem.mode = 'ok'; r = await msg(); ok(r.status === 200 && r.body.used === 1, 'failed calls never exhaust the allowance');

reset(); r = await msg('x'.repeat(2501)); ok(r.status === 400 && r.body.error === 'too_long' && !calls.length && !st.rpcLog.includes('dm_ai_reserve'), 'over-long prompt refused before using allowance or calling AI');
reset(); st.settings = [{ key: 'max_input_tokens', value: 500 }]; r = await msg('y'.repeat(1900)); ok(r.status === 400 && r.body.error === 'too_long' && !calls.length, 'prompt over the admin input-token cap refused');
reset(); st.settings = [{ key: 'max_input_tokens', value: 500 }]; r = await msg('short'); ok(r.status === 400 && r.body.error === 'too_long' && !calls.length && (st.usage.get(U + '|' + st.today)?.count ?? 0) === 0, 'request too big even for the bare prompt: refused and message given back');
reset(); gem.mode = 'truncated'; r = await msg(); ok(r.status === 200 && r.body.truncated === true && r.body.proposals.length === 0 && r.body.used === 0 && /smaller messages/.test(r.body.reply), 'reply cut off by the output limit: nothing applied, allowance given back');
reset(); gem.mode = 'dropped'; r = await msg('buy milk'); ok(r.status === 200 && r.body.proposals.length === 1 && /couldn.t apply 1 of those/.test(r.body.reply) && r.body.context_trimmed === null, 'dropped actions are admitted in the reply');
reset(); st.premium.add(U); st.settings = [{ key: 'max_input_tokens', value: 4000 }]; r = await msg('a normal short message'); ok(r.status === 200 && calls.length === 1, 'normal message under a tight input cap is trimmed, never falsely refused as too long');
reset(); await msg('add ' + Array.from({ length: 30 }, (_, i) => 'item' + i).join(', ')); ok(calls[0].generationConfig.maxOutputTokens > 1000, 'a long shopping list raises the output cap');
reset(); st.pastMessages = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'z'.repeat(1500) }));
await msg(); const full = calls[0].contents.length; reset(); st.settings = [{ key: 'max_input_tokens', value: 4300 }]; st.pastMessages = Array.from({ length: 12 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: 'z'.repeat(1500) }));
r = await msg(); ok(r.status === 200 && calls[0].contents.length < full && calls[0].contents.length >= 1, `old history trimmed to fit the input budget (${full} → ${calls[0]?.contents.length})`);

reset(); st.consent = false; r = await msg(); ok(r.status === 403 && r.body.error === 'consent_required' && !st.usage.size, 'no AI consent → refused, no allowance used');
reset(); r = await handler(new Request('https://x', { method: 'GET' })); ok(r.status === 405, 'GET refused');


// 0.99.2: receipt photos
const IMG = 'A'.repeat(400);
const RC = { is_receipt: true, store: 'Morrisons', total: 39.97, items: [{ name: 'Hovis bread', quantity: 2, amount: 2.78 }, { name: 'Oreo original twin', quantity: 1, amount: 2 }, { name: 'Balance before deductions', quantity: 1, amount: 39.97 }, { name: 'PAN ************4081', quantity: 1, amount: null }, { name: 'David.Gallop@morrisonsplc.co.uk', quantity: 1, amount: null }] };
const rec = (extra = {}, who = U) => call({ action: 'receipt', image: IMG, mime: 'image/jpeg', ...extra }, who);
resetFree(); r = await rec(); ok(r.status === 403 && r.body.error === 'premium_required' && !calls.length && !st.usage.size, 'receipt: free refused before any allowance or AI call');
reset(); st.consent = false; r = await rec(); ok(r.status === 403 && r.body.error === 'consent_required' && !calls.length, 'receipt: needs the AI agreement');
reset(); r = await rec({ mime: 'application/pdf' }); ok(r.status === 400 && r.body.error === 'bad_image' && !calls.length, 'receipt: wrong file type refused');
reset(); r = await rec({ image: 'not base64 !!' }); ok(r.status === 400 && !calls.length, 'receipt: junk image refused');
reset(); r = await rec({ image: 'A'.repeat(4_000_001) }); ok(r.status === 400 && !calls.length, 'receipt: oversized image refused');
reset(); gem = { mode: 'receipt', receipt: RC }; r = await rec();
ok(r.status === 200 && r.body.receipt.store === 'Morrisons' && r.body.receipt.totalPence === 3997, 'receipt: store + total in pence');
ok(r.body.receipt.items.length === 2 && r.body.receipt.items[0].name === 'Hovis bread' && r.body.receipt.items[0].quantity === 2 && r.body.receipt.items[0].pence === 278, 'receipt: items kept; totals, card number and email dropped');
ok(st.usage.get(U + '|' + st.today).count === 1 && r.body.used === 1 && r.body.limit === 15, 'receipt: uses one AI message');
ok(calls[0].contents[0].parts[0].inlineData?.mimeType === 'image/jpeg' && calls[0].contents[0].parts[0].inlineData.data === IMG, 'receipt: photo sent to Gemini as inline data');
ok(calls[0].generationConfig.responseSchema?.properties?.is_receipt && /receipt/i.test(calls[0].systemInstruction.parts[0].text), 'receipt: receipt schema + prompt used, not the chat ones');
reset(); ENV.AI_RECEIPT_MODEL = 'better-model'; gem = { mode: 'receipt', receipt: RC }; const before = calls.length; r = await rec();
ok(r.status === 200 && st.usage.get(U + '|' + st.today).model === 'gemini:better-model:receipt', 'receipt: AI_RECEIPT_MODEL used when set'); delete ENV.AI_RECEIPT_MODEL;
reset(); gem = { mode: 'receipt', receipt: { is_receipt: false, items: [] } }; r = await rec(); ok(r.status === 200 && r.body.receipt.isReceipt === false && st.usage.get(U + '|' + st.today).count === 0, 'receipt: not a receipt → message given back');
reset(); gem = { mode: '500' }; r = await rec(); ok(r.status === 502 && st.usage.get(U + '|' + st.today).count === 0, 'receipt: AI failure → message given back');
reset(); for (let i = 0; i < 15; i++) await msg(); gem = { mode: 'receipt', receipt: RC }; const c0 = calls.length; r = await rec(); ok(r.status === 429 && calls.length === c0, 'receipt: daily limit reached → refused, AI not called');
reset(); st.premium.clear(); st.premium.add(V); r = await rec({}, U); ok(r.status === 403, 'receipt: someone else\'s Premium does not count (only is_premium)');
console.log(`assistant_limits: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
