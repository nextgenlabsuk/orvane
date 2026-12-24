-- Hivora — Migration 038: saved receipts (0.99.3). NOT applied automatically: Luke types "Deploy" first.
--
-- A receipt read by "Scan a receipt" is saved as text: shop, day, total and the items with their prices. The photo is never
-- stored. Private to the person who scanned it (like spending): no circle_id, nobody else can read it.
-- Same pattern as the other data tables: stale-write guard (dm_touch), soft delete, synced_at cursor.
-- The app works before this is applied: receipts wait on the phone and sync once the table exists (sync.js NEWER_TABLES).
-- Reverse with supabase/migrations/038_receipts_ROLLBACK.sql.example.

create table if not exists public.receipts (
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id          uuid not null,
  store       text not null default '' check (char_length(store) <= 40),
  day         date not null,
  total_pence integer check (total_pence is null or total_pence between 0 and 1000000),
  items       jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 80 and pg_column_size(items) <= 16000),
  spend_id    uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  synced_at   timestamptz not null default clock_timestamp(),
  deleted_at  timestamptz,
  primary key (user_id, id)
);
create index if not exists receipts_user_idx on public.receipts (user_id, day desc) where deleted_at is null;
create index if not exists receipts_user_synced_idx on public.receipts (user_id, synced_at);

alter table public.receipts enable row level security;
drop policy if exists receipts_select on public.receipts;
drop policy if exists receipts_insert on public.receipts;
drop policy if exists receipts_update on public.receipts;
drop policy if exists receipts_delete on public.receipts;
create policy receipts_select on public.receipts for select to authenticated using (user_id = (select auth.uid()));
create policy receipts_insert on public.receipts for insert to authenticated with check (user_id = (select auth.uid()));
create policy receipts_update on public.receipts for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy receipts_delete on public.receipts for delete to authenticated using (user_id = (select auth.uid()));

drop trigger if exists dm_touch on public.receipts;
create trigger dm_touch before insert or update on public.receipts
  for each row execute function public.dm_touch();

revoke all on public.receipts from anon;
revoke truncate, references, trigger on public.receipts from authenticated;
grant select, insert, update, delete on public.receipts to authenticated;
