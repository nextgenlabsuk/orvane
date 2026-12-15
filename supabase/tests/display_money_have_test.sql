-- Migration 034: money_display_put keeps have / expected / projected (+ budget from 032), nothing else.
-- Run on a SCRATCH database after ALL migrations:  psql -v ON_ERROR_STOP=1 -d <scratch> -f supabase/tests/display_money_have_test.sql
\set ON_ERROR_STOP 1
begin;
insert into auth.users (id, email) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'amy@example.com') on conflict do nothing;
insert into public.entitlements (user_id, plan, status, source) values ('aaaaaaaa-0000-4000-8000-00000000000a', 'premium', 'active', 'manual')
  on conflict (user_id) do update set plan = 'premium', status = 'active', source = 'manual', current_period_end = null;   -- the display is Premium
do $t$
declare A uuid := 'aaaaaaaa-0000-4000-8000-00000000000a'; T text := 'display-secret-token-0123456789abcdefABCDEF'; code text; r jsonb;
begin
  perform set_config('role', 'anon', true); code := public.display_pair_start(T) ->> 'code';
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  assert (public.display_pair_approve(code) ->> 'ok')::boolean, 'paired';
  assert (public.money_display_set_pin('4821') ->> 'ok')::boolean, 'PIN set';
  assert (public.money_display_put('{"in":167290,"bills":60000,"spending":5000,"left":102290,"have":102290,"expected":17290,"projected":109580,"spare":7000,"toCome":1000,"budget":160290,"from":"2026-12-01","to":"2026-12-31","note":"x","list":[1],"have2":5}'::jsonb) ->> 'ok')::boolean, 'saved';
  perform set_config('role', 'anon', true); perform set_config('request.jwt.claim.sub', '', true);
  r := public.display_money(T, '4821');
  assert (r ->> 'ok')::boolean, 'unlocked';
  assert (r -> 'figures' ->> 'have')::int = 102290 and (r -> 'figures' ->> 'expected')::int = 17290 and (r -> 'figures' ->> 'projected')::int = 109580, 'the three new figures kept';
  assert (r -> 'figures' ->> 'budget')::int = 160290, 'budget kept (032)';
  assert not (r -> 'figures' ? 'note') and not (r -> 'figures' ? 'list') and not (r -> 'figures' ? 'have2'), 'nothing else kept';
  assert (select count(*) from jsonb_object_keys(r -> 'figures')) = 12, 'exactly 10 numbers + 2 dates';
  -- a negative projection is kept; a silly number isn't
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  perform public.money_display_put('{"in":1,"left":1,"projected":-40000,"have":100000000}'::jsonb);
  perform set_config('role', 'anon', true); perform set_config('request.jwt.claim.sub', '', true);
  r := public.display_money(T, '4821');
  assert (r -> 'figures' ->> 'projected')::int = -40000 and not (r -> 'figures' ? 'have'), 'negative kept, out-of-range dropped';
  -- anon can't call it
  begin perform public.money_display_put('{"in":1}'::jsonb); assert false, 'anon must not save figures'; exception when insufficient_privilege then null; end;
  raise notice 'display_money_have_test: all checks passed';
end $t$;
rollback;
