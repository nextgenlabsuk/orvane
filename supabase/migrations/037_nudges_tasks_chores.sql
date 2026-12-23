-- 037: Send to partner for tasks and chores too (0.98.0). Builds on 036_nudges.sql.
-- New kinds 'task' and 'chore', and their presets: task = do / forget / help / fyi, chore = do / turn / did.
-- Same rules as 036 (same circle, 30 a day, receiver answers). Needs Luke's "Deploy" before the 0.98.0 app ships.

alter table public.nudges drop constraint if exists nudges_kind_check;
alter table public.nudges add constraint nudges_kind_check check (kind in ('shopping', 'reminder', 'task', 'chore'));
alter table public.nudges drop constraint if exists nudges_msg_check;
alter table public.nudges add constraint nudges_msg_check
  check (msg in ('grab', 'out', 'passing', 'have', 'forget', 'do', 'late', 'fyi', 'help', 'turn', 'did'));

create or replace function public.nudge_send(p_kind text, p_item_id text, p_item_title text, p_item_detail text, p_msg text, p_note text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); cid uuid; them uuid; nid uuid;
  t text := btrim(regexp_replace(coalesce(p_item_title, ''), '\s+', ' ', 'g'));
  d text := btrim(regexp_replace(coalesce(p_item_detail, ''), '\s+', ' ', 'g'));
  n text := btrim(regexp_replace(coalesce(p_note, ''), '\s+', ' ', 'g'));
begin
  if me is null then return jsonb_build_object('ok', false, 'error', 'signed_out'); end if;
  select m.circle_id into cid from public.circle_members m where m.user_id = me limit 1;
  if cid is null then return jsonb_build_object('ok', false, 'error', 'no_partner'); end if;
  select m.user_id into them from public.circle_members m where m.circle_id = cid and m.user_id <> me limit 1;
  if them is null then return jsonb_build_object('ok', false, 'error', 'no_partner'); end if;
  if coalesce(p_item_id, '') = '' or t = ''
     or not ((p_kind = 'shopping' and p_msg in ('grab', 'out', 'passing', 'have'))
          or (p_kind = 'reminder' and p_msg in ('forget', 'do', 'late', 'fyi'))
          or (p_kind = 'task'     and p_msg in ('do', 'forget', 'help', 'fyi'))
          or (p_kind = 'chore'    and p_msg in ('do', 'turn', 'did'))) then
    return jsonb_build_object('ok', false, 'error', 'bad_input');
  end if;
  if (select count(*) from public.nudges x where x.from_user = me and x.created_at > now() - interval '24 hours') >= 30 then
    return jsonb_build_object('ok', false, 'error', 'limit');
  end if;
  insert into public.nudges (circle_id, from_user, to_user, kind, item_id, item_title, item_detail, msg, note)
  values (cid, me, them, p_kind, left(p_item_id, 64), left(t, 80), left(d, 120), p_msg, left(n, 140))
  returning id into nid;
  return jsonb_build_object('ok', true, 'id', nid);
end $$;
revoke all on function public.nudge_send(text, text, text, text, text, text) from public, anon;
grant execute on function public.nudge_send(text, text, text, text, text, text) to authenticated;
