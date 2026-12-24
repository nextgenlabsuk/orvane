-- 038 test: saved receipts. Private to the person who scanned them (even from a partner), limits, soft delete, stale writes.
-- Runs as the database owner on a scratch DB with every migration applied (see Known quirks: SQL testing).
\set ON_ERROR_STOP 1
drop table if exists test_results;
create table test_results (name text, ok boolean, detail text);
grant all on test_results to authenticated;
create or replace function t_ok(n text, c boolean, d text default '') returns void language sql as $$ insert into test_results values (n, coalesce(c, false), d) $$;
grant execute on function t_ok(text, boolean, text) to authenticated;

truncate auth.users cascade;
insert into auth.users (id, email) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'luke@example.com'), ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'sonya@example.com');
insert into public.circles (id, created_by) values ('99999999-9999-4999-8999-999999999999', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into public.circle_members (circle_id, user_id) values
  ('99999999-9999-4999-8999-999999999999', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), ('99999999-9999-4999-8999-999999999999', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

do $$
declare A uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; B uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  R uuid := '11111111-1111-4111-8111-111111111111'; cnt int; ok boolean; st timestamptz;
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', A::text, true);
  insert into public.receipts (id, store, day, total_pence, items, spend_id) values
    (R, 'Morrisons', '2026-12-24', 3997, '[{"n":"Hovis bread","q":2,"p":278},{"n":"Oreo original twin","q":1,"p":200}]', '22222222-2222-4222-8222-222222222222');
  select count(*) into cnt from public.receipts where id = R and user_id = A;
  perform t_ok('Luke saves a receipt (user_id from his login)', cnt = 1, cnt::text);
  -- someone else, even his partner, can't see or change it
  perform set_config('request.jwt.claim.sub', B::text, true);
  select count(*) into cnt from public.receipts;
  perform t_ok('partner cannot see it (receipts are private)', cnt = 0, cnt::text);
  update public.receipts set store = 'Hacked' where id = R;
  delete from public.receipts where id = R;
  perform set_config('request.jwt.claim.sub', A::text, true);
  select count(*) into cnt from public.receipts where id = R and store = 'Morrisons';
  perform t_ok('partner cannot change or delete it', cnt = 1, cnt::text);
  -- can't save one as someone else
  begin
    insert into public.receipts (user_id, id, store, day) values (B, gen_random_uuid(), 'X', '2026-12-24'); ok := false;
  exception when others then ok := true; end;
  perform t_ok('cannot save a receipt as someone else', ok);
  -- limits
  begin insert into public.receipts (id, store, day) values (gen_random_uuid(), repeat('x', 41), '2026-12-24'); ok := false; exception when check_violation then ok := true; end;
  perform t_ok('store name capped at 40', ok);
  begin insert into public.receipts (id, day, total_pence) values (gen_random_uuid(), '2026-12-24', -1); ok := false; exception when check_violation then ok := true; end;
  perform t_ok('negative total refused', ok);
  begin insert into public.receipts (id, day, items) values (gen_random_uuid(), '2026-12-24', (select jsonb_agg(jsonb_build_object('n', 'x', 'q', 1)) from generate_series(1, 81))); ok := false; exception when check_violation then ok := true; end;
  perform t_ok('more than 80 items refused', ok);
  begin insert into public.receipts (id, day, items) values (gen_random_uuid(), '2026-12-24', '{"n":"x"}'); ok := false; exception when check_violation then ok := true; end;
  perform t_ok('items must be a list', ok);
  begin insert into public.receipts (id, store) values (gen_random_uuid(), 'No day'); ok := false; exception when not_null_violation then ok := true; end;
  perform t_ok('a day is required', ok);
  -- stale write skipped, soft delete works
  select synced_at into st from public.receipts where id = R;
  update public.receipts set store = 'Old copy', updated_at = '2020-01-01' where id = R;
  select count(*) into cnt from public.receipts where id = R and store = 'Morrisons';
  perform t_ok('an older copy never overwrites a newer one', cnt = 1, cnt::text);
  update public.receipts set deleted_at = now(), updated_at = now() where id = R;
  select count(*) into cnt from public.receipts where id = R and deleted_at is not null and synced_at > st;
  perform t_ok('soft delete moves the sync cursor', cnt = 1, cnt::text);
end $$;

reset role;
do $$ declare cnt int; begin
  select count(*) into cnt from pg_policies where tablename = 'receipts';
  perform t_ok('4 policies on receipts', cnt = 4, cnt::text);
  perform t_ok('RLS on', (select relrowsecurity from pg_class where oid = 'public.receipts'::regclass));
  perform t_ok('anon has no access', not has_table_privilege('anon', 'public.receipts', 'select'));
  delete from auth.users where id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  select count(*) into cnt from public.receipts;
  perform t_ok('deleting the account deletes their receipts', cnt = 0, cnt::text);
end $$;

select case when bool_and(ok) then 'ALL PASS' else 'FAILURES' end, count(*) filter (where ok) || '/' || count(*) from test_results;
select name, detail from test_results where not ok;
