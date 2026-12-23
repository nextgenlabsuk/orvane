-- 036 test: Send to partner (nudges). Circle check, daily limit, only the receiver answers, RLS, cleanup.
-- Runs as the database owner on a scratch DB with every migration applied (see Known quirks: SQL testing).
\set ON_ERROR_STOP 1
drop table if exists test_results;
create table test_results (name text, ok boolean, detail text);
grant all on test_results to authenticated;
create or replace function t_ok(n text, c boolean, d text default '') returns void language sql as $$ insert into test_results values (n, coalesce(c, false), d) $$;
grant execute on function t_ok(text, boolean, text) to authenticated;

truncate auth.users cascade;
insert into auth.users (id, email) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'luke@example.com'), ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'sonya@example.com'),
  ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'solo@example.com'), ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'other@example.com');
insert into public.circles (id, created_by) values ('99999999-9999-4999-8999-999999999999', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into public.circle_members (circle_id, user_id) values
  ('99999999-9999-4999-8999-999999999999', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'), ('99999999-9999-4999-8999-999999999999', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

do $$
declare A uuid := 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; B uuid := 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
  C uuid := 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'; D uuid := 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  r jsonb; nid uuid; cnt int; ok boolean;
begin
  perform set_config('role', 'authenticated', true);
  -- Luke sends Sonya a shopping nudge
  perform set_config('request.jwt.claim.sub', A::text, true);
  r := public.nudge_send('shopping', 'item-1', '  Cranberry   sauce ', '', 'grab', 'the Ocean Spray one');
  perform t_ok('send: Luke → Sonya works', (r->>'ok')::boolean, r::text);
  nid := (r->>'id')::uuid;
  select count(*) into cnt from public.nudges where id = nid and to_user = B and item_title = 'Cranberry sauce' and note = 'the Ocean Spray one';
  perform t_ok('send: goes to the other circle member, title tidied', cnt = 1, 'rows ' || cnt);
  perform t_ok('send: a reminder preset on a shopping item is refused', (public.nudge_send('shopping', 'item-1', 'Milk', '', 'forget', '')->>'error') = 'bad_input');
  perform t_ok('send: an empty title is refused', (public.nudge_send('shopping', 'item-1', '   ', '', 'grab', '')->>'error') = 'bad_input');
  r := public.nudge_send('reminder', 'r-1', 'Nativity', 'Today · 2:00pm', 'forget', repeat('x', 300));
  perform t_ok('send: a long note is cut to 140', (select char_length(note) from public.nudges where id = (r->>'id')::uuid) = 140, r::text);

  -- RLS: both see it, nobody else does; nobody can write directly
  select count(*) into cnt from public.nudges; perform t_ok('RLS: Luke sees his sent nudges', cnt = 2, 'rows ' || cnt);
  perform set_config('request.jwt.claim.sub', B::text, true);
  select count(*) into cnt from public.nudges; perform t_ok('RLS: Sonya sees nudges sent to her', cnt = 2, 'rows ' || cnt);
  perform set_config('request.jwt.claim.sub', D::text, true);
  select count(*) into cnt from public.nudges; perform t_ok('RLS: someone else sees nothing', cnt = 0, 'rows ' || cnt);
  begin insert into public.nudges (circle_id, from_user, to_user, kind, item_id, item_title, msg) values ('99999999-9999-4999-8999-999999999999', D, B, 'shopping', 'x', 'x', 'grab');
    perform t_ok('RLS: direct insert refused', false);
  exception when insufficient_privilege then perform t_ok('RLS: direct insert refused', true); end;
  begin update public.nudges set answer = 'got_it';
    perform t_ok('RLS: direct update refused', false);
  exception when insufficient_privilege then perform t_ok('RLS: direct update refused', true); end;

  -- No partner
  perform set_config('request.jwt.claim.sub', C::text, true);
  perform t_ok('send: no circle → no_partner', (public.nudge_send('shopping', 'i', 'Milk', '', 'grab', '')->>'error') = 'no_partner');

  -- Answers: only the receiver
  perform set_config('request.jwt.claim.sub', A::text, true);
  perform t_ok('answer: the sender can''t answer their own nudge', (public.nudge_answer(nid, 'got_it')->>'error') = 'not_found');
  perform set_config('request.jwt.claim.sub', D::text, true);
  perform t_ok('answer: a stranger can''t answer', (public.nudge_answer(nid, 'got_it')->>'error') = 'not_found');
  perform set_config('request.jwt.claim.sub', B::text, true);
  perform t_ok('answer: an unknown answer is refused', (public.nudge_answer(nid, 'maybe')->>'error') = 'bad_input');
  r := public.nudge_answer(nid, 'on_it');
  select answer = 'on_it' and answered_at is not null and seen_at is not null into ok from public.nudges where id = nid;
  perform t_ok('answer: Sonya answers On it (answer, answered and seen times saved)', (r->>'ok')::boolean and ok, r::text);
  perform t_ok('seen: Sonya can mark one seen', (public.nudge_seen(nid)->>'ok')::boolean);
  perform set_config('request.jwt.claim.sub', A::text, true);
  perform t_ok('seen: the sender can''t mark it seen', not (public.nudge_seen(nid)->>'ok')::boolean);
  perform t_ok('Luke sees Sonya''s answer', (select answer from public.nudges where id = nid) = 'on_it');

  -- Daily limit: 30 in 24 hours (2 already sent)
  for i in 1..28 loop r := public.nudge_send('shopping', 'i' || i, 'Item ' || i, '', 'grab', ''); end loop;
  perform t_ok('limit: the 30th send still works', (r->>'ok')::boolean, r::text);
  perform t_ok('limit: the 31st is refused', (public.nudge_send('shopping', 'i31', 'Item 31', '', 'grab', '')->>'error') = 'limit');
  perform set_config('role', 'postgres', true);
  update public.nudges set created_at = now() - interval '25 hours' where from_user = A;
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  perform t_ok('limit: sending works again 24 hours later', (public.nudge_send('shopping', 'i32', 'Item 32', '', 'grab', '')->>'ok')::boolean);

  -- 037: tasks and chores
  perform set_config('role', 'postgres', true); delete from public.nudges where from_user = A; perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  perform t_ok('037: a task nudge works', (public.nudge_send('task', 't-1', 'Book the MOT', 'Today', 'help', '')->>'ok')::boolean);
  perform t_ok('037: a chore nudge works', (public.nudge_send('chore', 'c-1', 'Bins out', '', 'turn', '')->>'ok')::boolean);
  perform t_ok('037: a shopping preset on a chore is refused', (public.nudge_send('chore', 'c-1', 'Bins out', '', 'grab', '')->>'error') = 'bad_input');
  perform t_ok('037: an unknown kind is refused', (public.nudge_send('meal', 'm', 'Tea', '', 'do', '')->>'error') = 'bad_input');
  -- Signed out
  perform set_config('request.jwt.claim.sub', '', true);
  perform t_ok('signed out: refused', (public.nudge_send('shopping', 'i', 'Milk', '', 'grab', '')->>'error') = 'signed_out');

  -- Privileges and cleanup
  perform set_config('role', 'postgres', true);
  perform t_ok('privileges: anon can''t send', not has_function_privilege('anon', 'public.nudge_send(text,text,text,text,text,text)', 'execute'));
  perform t_ok('privileges: authenticated can''t run the cleanup', not has_function_privilege('authenticated', 'public.dm_nudges_cleanup()', 'execute'));
  update public.nudges set created_at = now() - interval '31 days' where item_id = 'item-1';
  perform public.dm_nudges_cleanup();
  select count(*) into cnt from public.nudges where item_id = 'item-1'; perform t_ok('cleanup: deletes nudges older than 30 days', cnt = 0);
  select count(*) into cnt from public.nudges; perform t_ok('cleanup: keeps newer ones', cnt > 0, 'rows ' || cnt);
  -- Leaving the circle removes nothing by itself, but a new send needs a partner again
  delete from public.circle_members where user_id = B;
  perform set_config('role', 'authenticated', true); perform set_config('request.jwt.claim.sub', A::text, true);
  perform t_ok('after Sonya leaves the circle: no_partner', (public.nudge_send('shopping', 'i', 'Milk', '', 'grab', '')->>'error') = 'no_partner');
end $$;

select case when ok then 'PASS' else 'FAIL' end || ' | ' || name || case when ok then '' else ' -> ' || coalesce(detail, '') end from test_results;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' from test_results;
