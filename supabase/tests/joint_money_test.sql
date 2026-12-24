-- 040 test: joint account. Each person shares only their OWN balance, spending and receipts, and only while their switch is on.
-- Runs as the database owner on a scratch DB with every migration applied.
\set ON_ERROR_STOP 1
drop table if exists test_results;
create table test_results (name text, ok boolean, detail text);
grant all on test_results to authenticated;
create or replace function t_ok(n text, c boolean, d text default '') returns void language sql as $$ insert into test_results values (n, coalesce(c, false), d) $$;
grant execute on function t_ok(text, boolean, text) to authenticated;

truncate auth.users cascade;
insert into auth.users (id, email) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'luke@example.com'), ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'sonya@example.com'), ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'stranger@example.com');
insert into public.circles (id, created_by) values ('99999999-9999-4999-8999-999999999999', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into public.circle_members (circle_id, user_id) values
  ('99999999-9999-4999-8999-999999999999', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), ('99999999-9999-4999-8999-999999999999', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

do $$
declare A uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; B uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'; C uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  K uuid := '99999999-9999-4999-8999-999999999999'; R uuid := '11111111-1111-4111-8111-111111111111';
  BAL uuid := '33333333-3333-4333-8333-333333333333'; SP uuid := '44444444-4444-4444-8444-444444444444';
  cnt int; ok boolean; j jsonb;
begin
  perform set_config('role', 'authenticated', true);
  -- switch off (default): sharing a balance is refused
  perform set_config('request.jwt.claim.sub', A::text, true);
  j := public.circle_status();
  perform t_ok('status says the database supports joint money', (j->>'joint_money')::boolean, j::text);
  perform t_ok('nobody shares money by default', not exists (select 1 from jsonb_array_elements(j->'members') m where (m->>'share_money')::boolean), j::text);
  begin
    insert into public.household_info (id, label, category, value, circle_id) values (BAL, 'Bank', 'balance', '{"a":111684}', K);
    ok := false;
  exception when others then ok := true; end;
  perform t_ok('switch off: a shared balance is refused', ok);
  insert into public.household_info (id, label, category, value) values (BAL, 'Bank', 'balance', '{"a":111684}');
  insert into public.household_info (id, label, category, value) values (SP, 'Tesco', 'spend', '{"a":2500}');
  insert into public.receipts (id, store, day, total_pence, items) values (R, 'Morrisons', '2026-12-24', 3997, '[]');
  -- Luke switches on, then shares
  j := public.circle_set_share_money(true);
  perform t_ok('Luke switches joint account on', (j->>'ok')::boolean and exists (select 1 from jsonb_array_elements(j->'members') m where (m->>'me')::boolean and (m->>'share_money')::boolean), j::text);
  update public.household_info set circle_id = K where id in (BAL, SP);
  update public.receipts set circle_id = K where id = R;
  select count(*) into cnt from public.household_info where circle_id = K and category in ('balance', 'spend');
  perform t_ok('Luke shares his balance and spending', cnt = 2, cnt::text);
  -- Sonya sees them, can't switch Luke's setting
  perform set_config('request.jwt.claim.sub', B::text, true);
  select count(*) into cnt from public.household_info where user_id = A and category in ('balance', 'spend');
  perform t_ok('Sonya sees Luke''s balance and spending', cnt = 2, cnt::text);
  select count(*) into cnt from public.receipts where user_id = A;
  perform t_ok('Sonya sees Luke''s receipt', cnt = 1, cnt::text);
  update public.receipts set store = 'Asda' where id = R and user_id = A;
  get diagnostics cnt = row_count;
  perform t_ok('Sonya can change a shared receipt', cnt = 1, cnt::text);
  delete from public.receipts where id = R and user_id = A;
  get diagnostics cnt = row_count;
  perform t_ok('Sonya cannot hard-delete it', cnt = 0, cnt::text);
  -- Sonya's own spending stays private until SHE switches on
  insert into public.household_info (id, label, category, value) values ('55555555-5555-4555-8555-555555555555', 'Boots', 'spend', '{"a":900}');
  begin
    update public.household_info set circle_id = K where id = '55555555-5555-4555-8555-555555555555';
    select count(*) into cnt from public.household_info where id = '55555555-5555-4555-8555-555555555555' and circle_id = K;
    ok := cnt = 0;
  exception when others then ok := true; end;
  perform t_ok('Sonya''s spending can''t be shared while her switch is off', ok);
  -- Sonya cannot share Luke's money for him: no row of hers can flip his switch
  begin
    update public.circle_members set share_money = true where user_id = A; ok := false;
  exception when insufficient_privilege then ok := true; end;
  perform t_ok('Sonya can''t flip Luke''s switch (no direct writes)', ok);
  perform public.circle_set_share_money(false);
  perform set_config('request.jwt.claim.sub', A::text, true);
  perform t_ok('her RPC only changes her own switch', (select bool_or((m->>'share_money')::boolean) from jsonb_array_elements(public.circle_status()->'members') m where (m->>'me')::boolean));
  perform set_config('request.jwt.claim.sub', B::text, true);
  -- stranger sees nothing
  perform set_config('request.jwt.claim.sub', C::text, true);
  select count(*) into cnt from public.household_info where user_id = A;
  perform t_ok('a stranger sees none of it', cnt = 0, cnt::text);
  select count(*) into cnt from public.receipts;
  perform t_ok('a stranger sees no receipts', cnt = 0, cnt::text);
  -- Luke switches off: hidden from Sonya straight away
  perform set_config('request.jwt.claim.sub', A::text, true);
  perform public.circle_set_share_money(false);
  perform set_config('request.jwt.claim.sub', B::text, true);
  select count(*) into cnt from public.household_info where user_id = A and category in ('balance', 'spend');
  perform t_ok('switch off: Sonya no longer sees his balance or spending', cnt = 0, cnt::text);
  select count(*) into cnt from public.receipts where user_id = A;
  perform t_ok('switch off: or his receipts', cnt = 0, cnt::text);
  -- still shared kinds unaffected
  perform set_config('request.jwt.claim.sub', A::text, true);
  insert into public.household_info (id, label, category, value, circle_id) values ('66666666-6666-4666-8666-666666666666', 'Milk', 'stock', '{"n":2}', K);
  perform set_config('request.jwt.claim.sub', B::text, true);
  select count(*) into cnt from public.household_info where user_id = A and category = 'stock';
  perform t_ok('kitchen stock (039) still shared', cnt = 1, cnt::text);
  perform set_config('request.jwt.claim.sub', A::text, true);
  select count(*) into cnt from public.household_info where user_id = A and category in ('balance', 'spend');
  perform t_ok('Luke still sees his own balance and spending after switching off', cnt = 2, cnt::text);
end $$;
select (case when ok then 'PASS ' else 'FAIL ' end) || name || case when ok then '' else ' ' || coalesce(detail, '') end from test_results;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from test_results;
