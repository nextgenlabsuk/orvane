-- 041 test: admins give Premium for a set time. Scratch DB with every migration applied.
\set ON_ERROR_STOP 1
drop table if exists test_results;
create table test_results (name text, ok boolean, detail text);
grant all on test_results to authenticated;
create or replace function t_ok(n text, c boolean, d text default '') returns void language sql as $$ insert into test_results values (n, coalesce(c, false), d) $$;
grant execute on function t_ok(text, boolean, text) to authenticated;
create or replace function t_prem(u uuid) returns boolean language sql security definer set search_path = '' as $$ select public.dm_has_own_premium(u) $$;
grant execute on function t_prem(uuid) to authenticated, anon;
create or replace function t_ent(u uuid) returns public.entitlements language sql security definer set search_path = '' as $$ select * from public.entitlements where user_id = u $$;
grant execute on function t_ent(uuid) to authenticated;
truncate auth.users cascade;
insert into auth.users (id, email) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'luke@example.com'), ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Friend@Example.com'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'payer@example.com'), ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'lapsed@example.com');
insert into public.admins (user_id) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into public.entitlements (user_id, plan, status, source, current_period_end, will_renew) values
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'premium', 'active', 'revenuecat', now() + interval '20 days', true),
  ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'premium', 'canceled', 'revenuecat', now() - interval '3 days', false)
on conflict (user_id) do update set plan = excluded.plan, status = excluded.status, source = excluded.source, current_period_end = excluded.current_period_end, will_renew = excluded.will_renew;
do $$
declare A uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; F uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'; j jsonb; ok boolean; e1 timestamptz;
begin
  perform set_config('role', 'authenticated', true);
  -- not an admin: refused
  perform set_config('request.jwt.claim.sub', F::text, true);
  begin perform public.admin_gift_premium('friend@example.com', 30); ok := false; exception when insufficient_privilege then ok := true; end;
  perform t_ok('a non-admin can''t give Premium (even to themselves)', ok);
  begin perform public.admin_gifts(); ok := false; exception when insufficient_privilege then ok := true; end;
  perform t_ok('a non-admin can''t list gifts', ok);
  perform t_ok('…and still isn''t Premium', not t_prem(F));
  -- admin
  perform set_config('request.jwt.claim.sub', A::text, true);
  j := public.admin_gift_premium('  FRIEND@example.com ', 30);
  perform t_ok('admin gives 30 days (email any case/spaces)', (j->>'ok')::boolean and not (j->>'extended')::boolean, j::text);
  perform t_ok('they are Premium now', t_prem(F));
  e1 := (t_ent(F)).current_period_end;
  perform t_ok('ends in 30 days, manual, won''t renew', e1 between now() + interval '29 days 23 hours' and now() + interval '30 days 1 hour'
    and (select x.source = 'manual' and x.will_renew = false and x.status = 'active' from t_ent(F) x), e1::text);
  j := public.admin_gift_premium('friend@example.com', 7);
  perform t_ok('a second gift adds 7 days on top', (j->>'extended')::boolean and (t_ent(F)).current_period_end between e1 + interval '6 days 23 hours' and e1 + interval '7 days 1 hour', j::text);
  perform t_ok('gift list shows them', (public.admin_gifts()->0->>'email') = 'Friend@Example.com', public.admin_gifts()::text);
  j := public.admin_gift_premium('payer@example.com', 30);
  perform t_ok('someone already paying is refused and untouched', j->>'error' = 'already_premium' and (select x.source = 'revenuecat' and x.will_renew from t_ent('cccccccc-cccc-4ccc-8ccc-cccccccccccc') x), j::text);
  j := public.admin_gift_premium('lapsed@example.com', 14);
  perform t_ok('someone whose subscription ended can be given a gift', (j->>'ok')::boolean and t_prem('dddddddd-dddd-4ddd-8ddd-dddddddddddd'), j::text);
  perform t_ok('unknown email: not_found', public.admin_gift_premium('nobody@example.com', 30)->>'error' = 'not_found');
  perform t_ok('0 or 400 days refused', public.admin_gift_premium('friend@example.com', 0)->>'error' = 'bad_days' and public.admin_gift_premium('friend@example.com', 400)->>'error' = 'bad_days');
  -- ending
  perform t_ok('ending a paying user''s plan is refused (no gift)', public.admin_end_gift('payer@example.com')->>'error' = 'no_gift' and t_prem('cccccccc-cccc-4ccc-8ccc-cccccccccccc'));
  j := public.admin_end_gift('friend@example.com');
  perform t_ok('ending a gift: back to Free straight away', (j->>'ok')::boolean and not t_prem(F), j::text);
  perform t_ok('gift list no longer shows them', not exists (select 1 from jsonb_array_elements(public.admin_gifts()) g where g->>'email' = 'Friend@Example.com'));
  -- expiry
  perform set_config('role', 'postgres', true);
  update public.entitlements set current_period_end = now() - interval '1 minute' where user_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  perform set_config('role', 'authenticated', true);
  perform t_ok('after the end date it stops by itself', not t_prem('dddddddd-dddd-4ddd-8ddd-dddddddddddd'));
  -- anon
  perform set_config('role', 'anon', true);
  begin perform public.admin_gift_premium('friend@example.com', 30); ok := false; exception when insufficient_privilege then ok := true; end;
  perform set_config('role', 'postgres', true);
  perform t_ok('signed out: can''t call it at all', ok);
end $$;
select (case when ok then 'PASS ' else 'FAIL ' end) || name || case when ok then '' else ' ' || coalesce(detail, '') end from test_results;
select count(*) filter (where ok) || '/' || count(*) || ' passed' from test_results;
