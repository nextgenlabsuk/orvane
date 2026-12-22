-- ==========================================================================
-- 035 — Notifications: send only the latest alert time that has passed (Luke, 22 Dec 2026)
--
-- Problem: a reminder set a few minutes ahead (with alerts at 24 h, 1 h, 15 min and 5 min before) got every alert at
-- once ("Due in 1 h", "Due in 15 min", "Due in 5 min" all at 12:22), because every alert time inside the 2-hour
-- catch-up window was sent. Editing the time sent the whole set again.
--
-- Fix: for each item and due time, only the alert with the SMALLEST lead whose time has passed is a candidate (the most
-- recent one), and only while it is inside the catch-up window. Earlier alerts that were skipped (the item was added or
-- moved after their time) are never sent late. A reminder made days ahead still gets each alert at its own time,
-- because the cron runs every minute and each alert is the latest one when its minute comes.
--
-- Same signature, columns and dedupe inputs as before, so send-due-notifications needs no change.
-- The app's own copy of this rule is app/js/schedule.js computeNotifications() (kept in step, 0.89.0).
-- Rollback: 035_notify_latest_lead_ROLLBACK.sql.example (the previous definition).
-- ==========================================================================
create or replace function public.due_notification_candidates(p_now timestamp with time zone default now(), p_catchup interval default '02:00:00'::interval)
 returns table(user_id uuid, source_type text, source_id uuid, notif_type text, title text, body text, lead integer, due_local text, notify_at timestamp with time zone)
 language sql
 stable security definer
 set search_path to ''
as $function$
  with items as (
    select t.user_id, 'task'::text as source_type, t.id as source_id, 'task'::text as notif_type,
           t.title, ''::text as note, t.due_date as d, t.due_time as tm
      from public.tasks t
     where not t.completed and t.deleted_at is null
    union all
    select a.user_id, 'appointment', a.id, 'appointment', a.title, a.note, a.appt_date, a.appt_time
      from public.appointments a
     where not a.done and a.deleted_at is null
    union all
    select r.user_id, 'reminder', r.id, case when r.category = 'bill' then 'bill' else 'reminder' end,
           r.title, r.note, r.remind_date, r.remind_time
      from public.reminders r
     where not r.done and r.deleted_at is null
  ), expanded as (
    select i.*, p.timezone, np.default_time, np.lead_minutes, np.tasks_enabled,
           np.appointments_enabled, np.reminders_enabled, np.bills_enabled,
           public.is_premium(i.user_id) as premium
      from items i
      join public.notification_preferences np on np.user_id = i.user_id and np.push_enabled
      join public.profiles p on p.id = i.user_id
  ), timed as (
    select e.*, l.lead,
           ((e.d + coalesce(e.tm, e.default_time)) at time zone e.timezone) as due_at
      from expanded e
      cross join lateral unnest(case when e.premium then e.lead_minutes else e.lead_minutes[1:1] end) as l(lead)
     where (e.notif_type = 'task'        and e.tasks_enabled)
        or (e.notif_type = 'appointment' and e.appointments_enabled)
        or (e.notif_type = 'reminder'    and e.reminders_enabled)
        or (e.notif_type = 'bill'        and e.bills_enabled)
  ), latest as (
    -- 035: of the alerts whose time has passed, keep only the most recent one (smallest lead) per item and due time
    select distinct on (t.source_type, t.source_id, t.due_at) t.*
      from timed t
     where (t.due_at - make_interval(mins => t.lead)) <= p_now
     order by t.source_type, t.source_id, t.due_at, t.lead asc
  )
  select t.user_id, t.source_type, t.source_id, t.notif_type, t.title,
         case
           when t.lead = 0 then 'Due now' || case when t.note <> '' then ' · ' || t.note else '' end
           when t.lead < 60 then 'Due in ' || t.lead || ' min' || case when t.note <> '' then ' · ' || t.note else '' end
           else 'Due in ' || (t.lead / 60) || ' h' || case when t.note <> '' then ' · ' || t.note else '' end
         end as body,
         t.lead,
         to_char(t.due_at at time zone t.timezone, 'YYYY-MM-DD"T"HH24:MI') as due_local,
         (t.due_at - make_interval(mins => t.lead)) as notify_at
    from latest t
   where (t.due_at - make_interval(mins => t.lead)) >  p_now - p_catchup;
$function$;
