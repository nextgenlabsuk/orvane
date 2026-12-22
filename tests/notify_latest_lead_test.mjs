/* 035 / 0.89.0: the in-app notification centre adds only the latest alert time that has passed (same rule as the server,
   supabase/tests/notify_latest_lead_test.sql). Luke, 22 Dec: a reminder set 5 min ahead with alerts at 24 h, 1 h, 15 min
   and 5 min showed all four. Run: node tests/notify_latest_lead_test.mjs */
import { computeNotifications } from '../app/js/schedule.js';
let pass = 0, fail = 0;
const ok = (n, c, d = '') => { if (c) pass++; else fail++; console.log(`${c ? 'PASS' : 'FAIL'} | ${n}${c ? '' : ` -> ${d}`}`); };
const prefs = { leadMinutes: [1440, 60, 15, 5], defaultTime: '09:00', tasks: true, reminders: true, appointments: true, bills: true };
const rem = (id, date, time, extra = {}) => ({ id, kind: 'reminder', title: `R ${id}`, date, time, done: false, note: '', ...extra });
const run = (now, reminders, premium = true, existingKeys = []) => computeNotifications({ now: new Date(now), tasks: [], reminders, prefs, premium, existingKeys }).filter((n) => n.type !== 'missed' && n.type !== 'summary');

let out = run('2026-12-22T12:22:15', [rem('a', '2026-12-22', '12:24')]);
ok('Luke\'s case at 12:22: one in-app alert, not four', out.length === 1, JSON.stringify(out.map((n) => n.body)));
ok('… "Due in 5 min" (the latest)', out[0] && out[0].body === 'Due in 5 min' && /:L5:/.test(out[0].dedupeKey), JSON.stringify(out[0]));
ok('… same dedupe key format the server uses', out[0] && out[0].dedupeKey === 'reminder:a:L5:2026-12-22T12:24', out[0] && out[0].dedupeKey);

const b = [rem('b', '2026-12-30', '10:00')];
ok('ahead: nothing before 24 h', run('2026-12-29T09:59:00', b).length === 0);
ok('ahead: 24 h at 10:00 the day before', (run('2026-12-29T10:00:20', b)[0] || {}).body === 'Due in 24 h');
const k24 = ['reminder:b:L1440:2026-12-30T10:00'];
ok('ahead: 1 h at 09:00 (24 h already shown)', JSON.stringify(run('2026-12-30T09:00:20', b, true, k24).map((n) => n.body)) === '["Due in 1 h"]');
ok('ahead: opening the app at 09:50 after missing 1 h and 15 min: only "Due in 15 min"', JSON.stringify(run('2026-12-30T09:50:00', b, true, k24).map((n) => n.body)) === '["Due in 15 min"]');
ok('ahead: an alert already shown is not added again', run('2026-12-30T09:56:00', b, true, ['reminder:b:L5:2026-12-30T10:00']).length === 0);
ok('free: only their first alert time (24 h here)', JSON.stringify(run('2026-12-30T09:56:00', b, false).map((n) => n.body)) === '["Due in 24 h"]');
ok('two items due together: one alert each', run('2026-12-22T12:22:15', [rem('a', '2026-12-22', '12:24'), rem('c', '2026-12-22', '12:24')]).length === 2);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
