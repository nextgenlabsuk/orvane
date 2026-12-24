-- Hivora — Migration 040: joint account. NOT applied automatically. Apply AFTER 039 (it repeats 039's 'stock' so either order of
-- 039-then-040 is safe; applying 039 after 040 would undo this one).
--
-- Each partner has their own "Joint account" switch (Settings › Sharing). When it is on, THEIR OWN bank balance, spending and
-- scanned receipts are shared with their partner, so both of you see the same Money figures. Nobody can share the other's money:
-- the database only shows a partner's balance/spending/receipt rows while the OWNER's switch is on. Turning it off hides them again
-- straight away, without copying anything.
--
-- What it changes
--   circle_members.share_money      new, default false (so nothing changes for anyone until they switch it on)
--   dm_shares_money(owner, circle)  true while that owner is in that circle with the switch on
--   circle_set_share_money(on)      the switch; only ever changes the caller's own row; returns circle_status()
--   household_info policies          'spend' and 'balance' rows may carry the circle id while the owner shares money (+ 039's 'stock')
--   receipts.circle_id               new column + policies, same rule
--   circle_status                    also reports "joint_money": true and each member's "share_money"
-- The assistant and the notification jobs still read only the signed-in person's own rows.
-- Reverse with supabase/migrations/040_joint_money_ROLLBACK.sql.example

alter table public.circle_members add column if not exists share_money boolean not null default false;

create or replace function public.dm_shares_money(p_owner uuid, p_circle uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_owner is not null and p_circle is not null and exists (
    select 1 from public.circle_members m where m.user_id = p_owner and m.circle_id = p_circle and m.share_money);
$$;
revoke all on function public.dm_shares_money(uuid, uuid) from public, anon;
grant execute on function public.dm_shares_money(uuid, uuid) to authenticated;

-- household_info: 023's rules + 039's 'stock' + spend/balance while the owner shares money
drop policy if exists household_info_select on public.household_info;
drop policy if exists household_info_insert on public.household_info;
drop policy if exists household_info_update on public.household_info;
create policy household_info_select on public.household_info for select to authenticated
  using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income', 'stock') or (category = 'amount' and public.dm_bill_shared(label, circle_id))
              or (category in ('spend', 'balance') and public.dm_shares_money(user_id, circle_id)))));
create policy household_info_insert on public.household_info for insert to authenticated
  with check (user_id = auth.uid() and (circle_id is null or (circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income', 'stock') or (category = 'amount' and public.dm_bill_shared(label, circle_id))
              or (category in ('spend', 'balance') and public.dm_shares_money(user_id, circle_id))))));
create policy household_info_update on public.household_info for update to authenticated
  using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income', 'stock') or (category = 'amount' and public.dm_bill_shared(label, circle_id))
              or (category in ('spend', 'balance') and public.dm_shares_money(user_id, circle_id)))))
  with check (
    (user_id = auth.uid() and (circle_id is null or (circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income', 'stock') or (category = 'amount' and public.dm_bill_shared(label, circle_id))
              or (category in ('spend', 'balance') and public.dm_shares_money(user_id, circle_id))))))
    or (circle_id is not null and circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income', 'stock') or (category = 'amount' and public.dm_bill_shared(label, circle_id))
              or (category in ('spend', 'balance') and public.dm_shares_money(user_id, circle_id))))
  );

-- receipts: shared while the owner shares money
alter table public.receipts add column if not exists circle_id uuid;
create index if not exists receipts_circle_idx on public.receipts (circle_id, synced_at) where circle_id is not null;
drop policy if exists receipts_select on public.receipts;
drop policy if exists receipts_insert on public.receipts;
drop policy if exists receipts_update on public.receipts;
drop policy if exists receipts_delete on public.receipts;
create policy receipts_select on public.receipts for select to authenticated
  using (user_id = (select auth.uid()) or (circle_id is not null and circle_id = (select public.my_circle_id()) and public.dm_shares_money(user_id, circle_id)));
create policy receipts_insert on public.receipts for insert to authenticated
  with check (user_id = (select auth.uid()) and (circle_id is null or (circle_id = (select public.my_circle_id()) and public.dm_shares_money(user_id, circle_id))));
create policy receipts_update on public.receipts for update to authenticated
  using (user_id = (select auth.uid()) or (circle_id is not null and circle_id = (select public.my_circle_id()) and public.dm_shares_money(user_id, circle_id)))
  with check ((user_id = (select auth.uid()) and (circle_id is null or (circle_id = (select public.my_circle_id()) and public.dm_shares_money(user_id, circle_id))))
    or (circle_id is not null and circle_id = (select public.my_circle_id()) and public.dm_shares_money(user_id, circle_id)));
create policy receipts_delete on public.receipts for delete to authenticated using (user_id = (select auth.uid()));

create or replace function public.circle_set_share_money(p_on boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'signed_out'); end if;
  update public.circle_members set share_money = coalesce(p_on, false) where user_id = auth.uid();
  if not found then return jsonb_build_object('ok', false, 'error', 'no_circle'); end if;
  return public.circle_status() || jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.circle_set_share_money(boolean) from public, anon;
grant execute on function public.circle_set_share_money(boolean) to authenticated;

create or replace function public.circle_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare cid uuid := public.my_circle_id();
begin
  if auth.uid() is null or cid is null then return jsonb_build_object('circle_id', null, 'members', '[]'::jsonb, 'events_bills', true, 'income_share', true, 'joint_money', true, 'partner_premium', false); end if;
  return jsonb_build_object(
    'circle_id', cid,
    'events_bills', true,
    'income_share', true,
    'joint_money', true,
    'partner_premium', exists (select 1 from public.circle_members m where m.circle_id = cid and m.user_id <> auth.uid() and public.dm_has_own_premium(m.user_id)),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'name', coalesce(nullif(p.display_name, ''), 'Your partner'), 'me', m.user_id = auth.uid(), 'share_money', m.share_money) order by m.joined_at)
      from public.circle_members m left join public.profiles p on p.id = m.user_id
      where m.circle_id = cid), '[]'::jsonb),
    'invite_expires_at', (select max(i.expires_at) from public.circle_invites i where i.circle_id = cid and i.expires_at > now())
  );
end;
$$;
revoke all on function public.circle_status() from public, anon;
grant execute on function public.circle_status() to authenticated;
