-- 035 test: only the latest alert time that has passed is a candidate (no burst of alerts for an item added late).
-- Runs as the database owner on a scratch DB with every migration applied (see Known quirks: SQL testing).
\set ON_ERROR_STOP 1
drop table if exists test_results;
create table test_results (name text, ok boolean, detail text);
create or replace function t_ok(n text, c boolean, d text default '') returns void language sql as $$ insert into test_results values (n, coalesce(c, false), d) $$;
create or replace function t_rows(n text, q text, expected int) returns void language plpgsql as $$
declare c int; begin execute 'select count(*) from (' || q || ') s' into c; insert into test_results values (n, c = expected, 'got ' || c || ', expected ' || expected);
exception when others then insert into test_results values (n, false, sqlerrm); end $$;

truncate auth.users cascade;
insert into auth.users (id, email) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'a@example.com'), ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'b@example.com');
update public.profiles set timezone = 'Europe/London';
-- A is Premium with four alert times (like Luke: 24 h, 1 h, 15 min, 5 min); B is free (first alert time only)
update public.entitlements set plan = 'premium', source = 'manual' where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
update public.notification_preferences set push_enabled = true, reminders_enabled = true, tasks_enabled = true, lead_minutes = '{1440,60,15,5}' where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
update public.notification_preferences set push_enabled = true, reminders_enabled = true, lead_minutes = '{15}' where user_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
select t_ok('setup: A premium with 4 alert times', public.is_premium('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') and (select lead_minutes from public.notification_preferences where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa') = '{1440,60,15,5}',
  (select lead_minutes::text from public.notification_preferences where user_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'));

-- Luke's case: a reminder due 22 Dec 12:24 (London = UTC in December), set at 12:22
insert into public.reminders (id, user_id, title, category, remind_date, remind_time)
values ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Test reminder', 'general', '2026-12-22', '12:24');
select t_rows('Luke''s case at 12:22: ONE alert, not four',
  'select 1 from public.due_notification_candidates(''2026-12-22T12:22:15Z'') where source_id = ''11111111-1111-4111-8111-111111111111''', 1);
select t_ok('… and it is the latest one: "Due in 5 min"',
  (select body from public.due_notification_candidates('2026-12-22T12:22:15Z') where source_id = '11111111-1111-4111-8111-111111111111') = 'Due in 5 min');
select t_rows('no "Due in 24 h" for something due in 2 minutes',
  'select 1 from public.due_notification_candidates(''2026-12-22T12:22:15Z'') where source_id = ''11111111-1111-4111-8111-111111111111'' and lead = 1440', 0);

-- A reminder made days ahead: each alert at its own time, one at a time
insert into public.reminders (id, user_id, title, category, remind_date, remind_time)
values ('22222222-2222-4222-8222-222222222222', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Dentist', 'general', '2026-12-30', '10:00');
select t_rows('ahead: nothing before 24 h', 'select 1 from public.due_notification_candidates(''2026-12-29T09:59:00Z'') where source_id = ''22222222-2222-4222-8222-222222222222''', 0);
select t_ok('ahead: 24 h alert at 10:00 the day before', (select lead from public.due_notification_candidates('2026-12-29T10:00:20Z') where source_id = '22222222-2222-4222-8222-222222222222') = 1440);
select t_ok('ahead: 1 h alert at 09:00', (select lead from public.due_notification_candidates('2026-12-30T09:00:20Z') where source_id = '22222222-2222-4222-8222-222222222222') = 60);
select t_ok('ahead: 15 min alert at 09:45', (select lead from public.due_notification_candidates('2026-12-30T09:45:20Z') where source_id = '22222222-2222-4222-8222-222222222222') = 15);
select t_ok('ahead: 5 min alert at 09:55', (select lead from public.due_notification_candidates('2026-12-30T09:55:20Z') where source_id = '22222222-2222-4222-8222-222222222222') = 5);
select t_rows('ahead: never more than one at a time (09:56)', 'select 1 from public.due_notification_candidates(''2026-12-30T09:56:00Z'') where source_id = ''22222222-2222-4222-8222-222222222222''', 1);
select t_rows('ahead: still the 2 h catch-up limit (nothing at 12:00, 2 h after the last alert)', 'select 1 from public.due_notification_candidates(''2026-12-30T12:00:00Z'') where source_id = ''22222222-2222-4222-8222-222222222222''', 0);

-- Two different items due at once still both alert; free users get their single alert
insert into public.reminders (id, user_id, title, category, remind_date, remind_time)
values ('33333333-3333-4333-8333-333333333333', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Bins out', 'general', '2026-12-22', '12:24'),
       ('44444444-4444-4444-8444-444444444444', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'B thing', 'general', '2026-12-22', '12:30');
select t_rows('two items due together: one alert each', 'select 1 from public.due_notification_candidates(''2026-12-22T12:22:15Z'') where user_id = ''aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa''', 2);
select t_ok('free user: their one alert time (15 min) at 12:15', (select lead from public.due_notification_candidates('2026-12-22T12:15:20Z') where source_id = '44444444-4444-4444-8444-444444444444') = 15);
-- bills keep their type
insert into public.reminders (id, user_id, title, category, remind_date)
values ('55555555-5555-4555-8555-555555555555', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'EDF', 'bill', '2026-12-31');
select t_ok('bills still come through as bill', (select notif_type from public.due_notification_candidates('2026-12-31T08:56:00Z') where source_id = '55555555-5555-4555-8555-555555555555') = 'bill');
-- the server can still call it, a signed-in user still can't
select t_ok('service_role can still run it', has_function_privilege('service_role', 'public.due_notification_candidates(timestamptz, interval)', 'execute'));
select t_ok('authenticated still cannot', not has_function_privilege('authenticated', 'public.due_notification_candidates(timestamptz, interval)', 'execute'));

select case when ok then 'PASS' else 'FAIL' end as result, name, case when ok then '' else detail end as detail from test_results order by ok, name;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from test_results;
