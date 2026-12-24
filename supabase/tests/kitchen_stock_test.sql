-- 039 test: Kitchen stock rows (household_info category 'stock') are shared in a circle; other kinds keep their old rules.
-- Runs as the database owner on a scratch DB with every migration applied (see Known quirks: SQL testing).
\set ON_ERROR_STOP 1
drop table if exists test_results;
create table test_results (name text, ok boolean, detail text);
grant all on test_results to authenticated;
create or replace function t_ok(n text, c boolean, d text default '') returns void language sql as $$ insert into test_results values (n, coalesce(c, false), d) $$;
grant execute on function t_ok(text, boolean, text) to authenticated;
grant select, insert, update, delete on public.household_info to authenticated;

truncate auth.users cascade;
insert into auth.users (id, email) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'luke@example.com'), ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'sonya@example.com'), ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'other@example.com');
insert into public.circles (id, created_by) values ('99999999-9999-4999-8999-999999999999', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into public.circle_members (circle_id, user_id) values
  ('99999999-9999-4999-8999-999999999999', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), ('99999999-9999-4999-8999-999999999999', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

do $$
declare A uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; B uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'; C uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  CID uuid := '99999999-9999-4999-8999-999999999999'; S uuid := '11111111-1111-4111-8111-111111111111'; cnt int; ok boolean;
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', A::text, true);
  insert into public.household_info (id, label, category, value, circle_id) values (S, 'Oreos', 'stock', '{"n":2,"c":"other"}', CID);
  perform t_ok('Luke adds a shared stock item', true);
  begin insert into public.household_info (id, label, category, value, circle_id) values (gen_random_uuid(), 'Tesco', 'spend', '{"a":100}', CID); ok := false;
  exception when others then ok := true; end;
  perform t_ok('spending still can''t be shared', ok);
  perform set_config('request.jwt.claim.sub', B::text, true);
  select count(*) into cnt from public.household_info where id = S;
  perform t_ok('Sonya sees it', cnt = 1, cnt::text);
  update public.household_info set value = '{"n":0,"c":"other"}', updated_at = now() where id = S;
  perform set_config('request.jwt.claim.sub', A::text, true);
  select count(*) into cnt from public.household_info where id = S and value like '%"n":0%';
  perform t_ok('Sonya''s change (ran out) reaches Luke', cnt = 1, cnt::text);
  perform set_config('request.jwt.claim.sub', C::text, true);
  select count(*) into cnt from public.household_info where id = S;
  perform t_ok('someone outside the circle can''t see it', cnt = 0, cnt::text);
  perform set_config('request.jwt.claim.sub', B::text, true);
  delete from public.household_info where id = S;
  perform set_config('request.jwt.claim.sub', A::text, true);
  select count(*) into cnt from public.household_info where id = S;
  perform t_ok('only the owner can hard-delete (the app soft-deletes)', cnt = 1, cnt::text);
  insert into public.household_info (id, label, category, value) values (gen_random_uuid(), 'Bread', 'stock', '{"n":1}');
  perform t_ok('a private stock item (no circle) still works', true);
end $$;

reset role;
select case when bool_and(ok) then 'ALL PASS' else 'FAILURES' end, count(*) filter (where ok) || '/' || count(*) from test_results;
select name, detail from test_results where not ok;
