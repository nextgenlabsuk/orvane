-- Hivora — Migration 039: Kitchen stock (0.99.4) can be shared with a partner. NOT applied automatically: Luke types "Deploy" first.
--
-- Kitchen stock items are household_info rows with category 'stock' (label = item, value = JSON {n: how many, c: aisle}).
-- Like notes, key dates and chores, they carry the circle id once someone is in a circle, so both partners see and
-- change one stock list. This only adds 'stock' to the list of shared kinds in the three policies (same as 023 otherwise).
-- Apply BEFORE merging the app change: until then a shared stock row would be refused by the database.
-- Reverse with supabase/migrations/039_kitchen_stock_shared_ROLLBACK.sql.example (puts 023's policies back).

drop policy if exists household_info_select on public.household_info;
drop policy if exists household_info_insert on public.household_info;
drop policy if exists household_info_update on public.household_info;
create policy household_info_select on public.household_info for select to authenticated
  using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income', 'stock') or (category = 'amount' and public.dm_bill_shared(label, circle_id)))));
create policy household_info_insert on public.household_info for insert to authenticated
  with check (user_id = auth.uid() and (circle_id is null or (circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income', 'stock') or (category = 'amount' and public.dm_bill_shared(label, circle_id))))));
create policy household_info_update on public.household_info for update to authenticated
  using (user_id = auth.uid() or (circle_id is not null and circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income', 'stock') or (category = 'amount' and public.dm_bill_shared(label, circle_id)))))
  with check (
    (user_id = auth.uid() and (circle_id is null or (circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income', 'stock') or (category = 'amount' and public.dm_bill_shared(label, circle_id))))))
    or (circle_id is not null and circle_id = (select public.my_circle_id())
         and (category in ('note', 'date', 'chore', 'income', 'stock') or (category = 'amount' and public.dm_bill_shared(label, circle_id))))
  );
