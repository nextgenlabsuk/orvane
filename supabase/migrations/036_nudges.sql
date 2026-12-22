-- 036: Send to partner (claude/send-to-partner-spec.md).
-- A "nudge" is a short preset message about one shopping item or reminder, from one circle member to the other
-- ("Can you grab this? Cranberry sauce"), with an optional note and one answer (On it / Got it already / Can't today / OK).
-- People read their own nudges (sent or received) through RLS; every write goes through the security-definer RPCs
-- below, which check the circle, the daily limit and who may answer. Rows older than 30 days are deleted nightly.
-- Not sent to the AI. Needs Luke's "Deploy" before the 0.97.0 app ships.

create table if not exists public.nudges (
  id           uuid primary key default gen_random_uuid(),
  circle_id    uuid not null references public.circles(id) on delete cascade,
  from_user    uuid not null references auth.users(id) on delete cascade,
  to_user      uuid not null references auth.users(id) on delete cascade,
  kind         text not null check (kind in ('shopping', 'reminder')),
  item_id      text not null check (char_length(item_id) between 1 and 64),
  item_title   text not null check (char_length(item_title) between 1 and 80),
  item_detail  text not null default '' check (char_length(item_detail) <= 120),
  msg          text not null check (msg in ('grab', 'out', 'passing', 'have', 'forget', 'do', 'late', 'fyi')),
  note         text not null default '' check (char_length(note) <= 140),
  answer       text check (answer in ('on_it', 'got_it', 'cant', 'ok')),
  answered_at  timestamptz,
  seen_at      timestamptz,
  created_at   timestamptz not null default now(),
  check (from_user <> to_user)
);
create index if not exists nudges_to_user_idx   on public.nudges (to_user, created_at desc);
create index if not exists nudges_from_user_idx on public.nudges (from_user, created_at desc);

alter table public.nudges enable row level security;
drop policy if exists nudges_select_own on public.nudges;
create policy nudges_select_own on public.nudges for select to authenticated
  using ((select auth.uid()) in (from_user, to_user));
revoke all on public.nudges from public, anon, authenticated;
grant select on public.nudges to authenticated;

-- Send: both people must be in the same circle; 30 sends in any 24 hours per person.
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
  if p_kind not in ('shopping', 'reminder') or coalesce(p_item_id, '') = '' or t = ''
     or (p_kind = 'shopping' and p_msg not in ('grab', 'out', 'passing', 'have'))
     or (p_kind = 'reminder' and p_msg not in ('forget', 'do', 'late', 'fyi')) then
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

-- Answer: only the person it was sent to, once they're still in the same circle.
create or replace function public.nudge_answer(p_id uuid, p_answer text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); r public.nudges;
begin
  if me is null then return jsonb_build_object('ok', false, 'error', 'signed_out'); end if;
  if p_answer not in ('on_it', 'got_it', 'cant', 'ok') then return jsonb_build_object('ok', false, 'error', 'bad_input'); end if;
  select * into r from public.nudges where id = p_id;
  if r.id is null or r.to_user <> me then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  update public.nudges set answer = p_answer, answered_at = now(), seen_at = coalesce(seen_at, now()) where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

-- Seen (dismissed without an answer): only the receiver.
create or replace function public.nudge_seen(p_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if me is null then return jsonb_build_object('ok', false, 'error', 'signed_out'); end if;
  update public.nudges set seen_at = coalesce(seen_at, now()) where id = p_id and to_user = me;
  return jsonb_build_object('ok', found);
end $$;

create or replace function public.dm_nudges_cleanup()
returns void language sql security definer set search_path = '' as $$
  delete from public.nudges where created_at < now() - interval '30 days';
$$;

revoke all on function public.nudge_send(text, text, text, text, text, text) from public, anon;
revoke all on function public.nudge_answer(uuid, text) from public, anon;
revoke all on function public.nudge_seen(uuid) from public, anon;
revoke all on function public.dm_nudges_cleanup() from public, anon, authenticated;
grant execute on function public.nudge_send(text, text, text, text, text, text) to authenticated;
grant execute on function public.nudge_answer(uuid, text) to authenticated;
grant execute on function public.nudge_seen(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job where jobname = 'hivora-nudges-cleanup';
    perform cron.schedule('hivora-nudges-cleanup', '23 3 * * *', 'select public.dm_nudges_cleanup();');
  end if;
end $$;
