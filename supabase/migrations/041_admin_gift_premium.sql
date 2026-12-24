-- Hivora — Migration 041: admins can give someone Premium for a set time. NOT applied automatically.
--
-- admin_gift_premium(email, days)  is_admin() only. Gives Premium for 1–366 days, by the email they signed up with.
--                                   A gift on top of a gift adds the days. Refused for anyone already paying (App Store /
--                                   Play via RevenueCat, lifetime, Stripe, test), so a real subscription is never touched.
--                                   Stored on entitlements as source 'manual', status 'active', will_renew false and an end
--                                   date; dm_has_own_premium already treats that as Premium until the date, and a partner
--                                   in their circle is covered too (024), like any Premium.
-- admin_end_gift(email)            ends a gift now (only a 'manual' one).
-- admin_gifts()                    the gifts still running: email, end date. Admins only.
-- Nobody is charged: no store is involved.
-- Reverse with supabase/migrations/041_admin_gift_premium_ROLLBACK.sql.example

create or replace function public.admin_gift_premium(p_email text, p_days integer)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare uid uuid; e public.entitlements%rowtype; base timestamptz; until timestamptz;
begin
  if not public.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  if p_days is null or p_days < 1 or p_days > 366 then return jsonb_build_object('ok', false, 'error', 'bad_days'); end if;
  select u.id into uid from auth.users u where lower(u.email) = lower(trim(coalesce(p_email, ''))) limit 1;
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  select * into e from public.entitlements where user_id = uid;
  if found and e.source <> 'manual' and public.dm_has_own_premium(uid) then return jsonb_build_object('ok', false, 'error', 'already_premium'); end if;
  base := case when found and e.source = 'manual' and e.plan = 'premium' and e.current_period_end > now() then e.current_period_end else now() end;
  until := base + make_interval(days => p_days);
  insert into public.entitlements (user_id, plan, status, source, current_period_end, will_renew, product_id, updated_at)
  values (uid, 'premium', 'active', 'manual', until, false, 'gift', now())
  on conflict (user_id) do update set plan = 'premium', status = 'active', source = 'manual', current_period_end = until,
    will_renew = false, product_id = 'gift', updated_at = now();
  return jsonb_build_object('ok', true, 'until', until, 'extended', base > now());
end;
$$;
revoke all on function public.admin_gift_premium(text, integer) from public, anon;
grant execute on function public.admin_gift_premium(text, integer) to authenticated;

create or replace function public.admin_end_gift(p_email text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare uid uuid;
begin
  if not public.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  select u.id into uid from auth.users u where lower(u.email) = lower(trim(coalesce(p_email, ''))) limit 1;
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  update public.entitlements set plan = 'free', status = 'canceled', current_period_end = now(), updated_at = now()
   where user_id = uid and source = 'manual';
  if not found then return jsonb_build_object('ok', false, 'error', 'no_gift'); end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.admin_end_gift(text) from public, anon;
grant execute on function public.admin_end_gift(text) to authenticated;

create or replace function public.admin_gifts()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then raise exception 'not_authorised' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('email', u.email, 'until', e.current_period_end) order by e.current_period_end)
    from public.entitlements e join auth.users u on u.id = e.user_id
    where e.source = 'manual' and e.plan = 'premium' and e.current_period_end > now()), '[]'::jsonb);
end;
$$;
revoke all on function public.admin_gifts() from public, anon;
grant execute on function public.admin_gifts() to authenticated;
