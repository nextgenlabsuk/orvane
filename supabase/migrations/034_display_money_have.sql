-- 034 (0.69.0, App dev chat): Money on the kitchen display leads with the money you actually have.
-- The phone now also sends three numbers: have (pay that arrived − bills paid − spending), expected (pay still to come in
-- the money month) and projected (have + expected − bills still to pay). Until this is applied the database simply drops
-- them (money_display_put keeps only the keys it knows) and the display shows "You have now" from `left` without the
-- Expected / Projected line, so the app works either way.
--
-- NOTE: this also includes 032's one change ('budget' for the plan line). If 034 is applied, 032 isn't needed any more
-- (applying both, in either order, is harmless: the last one wins and 034's list is a superset of 032's).
--
-- Changes nothing else: no table changes, no data changes, same privileges (signed-in only, own row only).
-- Rollback: supabase/migrations/034_display_money_have_ROLLBACK.sql.example
create or replace function public.money_display_put(p_figures jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); k text; f jsonb := '{}'::jsonb;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_signed_in'); end if;
  if jsonb_typeof(p_figures) <> 'object' then return jsonb_build_object('ok', false, 'error', 'bad_figures'); end if;
  foreach k in array array['in', 'bills', 'spending', 'left', 'spare', 'toCome', 'budget', 'have', 'expected', 'projected'] loop
    if p_figures ? k and jsonb_typeof(p_figures -> k) = 'number' and abs((p_figures ->> k)::numeric) <= 99999999 then f := f || jsonb_build_object(k, trunc((p_figures ->> k)::numeric)); end if;
  end loop;
  if p_figures ? 'from' and (p_figures ->> 'from') ~ '^\d{4}-\d{2}-\d{2}$' then f := f || jsonb_build_object('from', p_figures ->> 'from'); end if;
  if p_figures ? 'to'   and (p_figures ->> 'to')   ~ '^\d{4}-\d{2}-\d{2}$' then f := f || jsonb_build_object('to', p_figures ->> 'to'); end if;
  update public.display_money set figures = f, updated_at = now() where owner_id = uid;
  if not found then return jsonb_build_object('ok', false, 'error', 'off'); end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke all on function public.money_display_put(jsonb) from public, anon;
grant execute on function public.money_display_put(jsonb) to authenticated;
