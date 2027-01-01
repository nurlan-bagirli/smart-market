-- Stage 7: advanced household spending and price-watch foundation.
-- Additive only: existing tables and records are not modified or deleted.
create table if not exists smart_market.expense_entries (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references smart_market.households(id) on delete cascade,
  amount numeric(12,2) not null check (amount > 0),
  category text not null default 'Digər' check (char_length(trim(category)) between 1 and 80),
  note text,
  spent_on date not null default current_date,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);
create index if not exists idx_expense_entries_household_date on smart_market.expense_entries(household_id, spent_on desc);
create table if not exists smart_market.price_alert_rules (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references smart_market.households(id) on delete cascade,
  product_id uuid not null,
  target_price numeric(12,2) not null check (target_price > 0),
  currency text not null default 'AZN' check (currency = 'AZN'),
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (product_id, household_id) references smart_market.products(id, household_id) on delete cascade,
  unique (household_id, product_id)
);
alter table smart_market.expense_entries enable row level security;
alter table smart_market.price_alert_rules enable row level security;
drop policy if exists "expense_entries_select_member" on smart_market.expense_entries;
create policy "expense_entries_select_member" on smart_market.expense_entries for select to authenticated using (smart_market_private.is_household_member(household_id));
drop policy if exists "expense_entries_insert_member" on smart_market.expense_entries;
create policy "expense_entries_insert_member" on smart_market.expense_entries for insert to authenticated with check (smart_market_private.is_household_member(household_id) and created_by = (select auth.uid()));
drop policy if exists "expense_entries_update_member" on smart_market.expense_entries;
create policy "expense_entries_update_member" on smart_market.expense_entries for update to authenticated using (smart_market_private.is_household_member(household_id)) with check (smart_market_private.is_household_member(household_id));
drop policy if exists "expense_entries_delete_member" on smart_market.expense_entries;
create policy "expense_entries_delete_member" on smart_market.expense_entries for delete to authenticated using (smart_market_private.is_household_member(household_id));
drop policy if exists "price_alert_rules_select_member" on smart_market.price_alert_rules;
create policy "price_alert_rules_select_member" on smart_market.price_alert_rules for select to authenticated using (smart_market_private.is_household_member(household_id));
drop policy if exists "price_alert_rules_insert_member" on smart_market.price_alert_rules;
create policy "price_alert_rules_insert_member" on smart_market.price_alert_rules for insert to authenticated with check (smart_market_private.is_household_member(household_id) and created_by = (select auth.uid()));
drop policy if exists "price_alert_rules_update_member" on smart_market.price_alert_rules;
create policy "price_alert_rules_update_member" on smart_market.price_alert_rules for update to authenticated using (smart_market_private.is_household_member(household_id)) with check (smart_market_private.is_household_member(household_id));
drop policy if exists "price_alert_rules_delete_member" on smart_market.price_alert_rules;
create policy "price_alert_rules_delete_member" on smart_market.price_alert_rules for delete to authenticated using (smart_market_private.is_household_member(household_id));
grant select, insert, update, delete on smart_market.expense_entries to authenticated;
grant select, insert, update, delete on smart_market.price_alert_rules to authenticated;
